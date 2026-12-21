from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
import stripe

from .config import settings


class StripeServiceError(Exception):
    pass


def _get_client() -> stripe.StripeClient | None:
    key = settings.resolved_stripe_secret_key
    if not key:
        return None
    return stripe.StripeClient(key)


def get_stripe_status() -> dict[str, Any]:
    key = settings.resolved_stripe_secret_key
    pub = (settings.stripe_public_key or "").strip()
    if not key:
        return {
            "configured": False,
            "connected": False,
            "mode": "unconfigured",
            "accountId": None,
            "businessName": None,
            "currency": "USD",
            "publicKeyPresent": bool(pub),
            "error": "STRIPE_SECRET_KEY not set in apps/api/.env",
        }

    mode = "live" if key.startswith("sk_live_") else "test"
    try:
        acct = stripe.Account.retrieve(api_key=key)
        dashboard = getattr(getattr(acct, "settings", None), "dashboard", None)
        biz = getattr(acct, "business_profile", None)
        return {
            "configured": True,
            "connected": True,
            "mode": mode,
            "accountId": getattr(acct, "id", None),
            "businessName": (
                getattr(biz, "name", None)
                or getattr(dashboard, "display_name", None)
                or "Stripe Account"
            ),
            "currency": (getattr(acct, "default_currency", None) or "usd").upper(),
            "publicKeyPresent": bool(pub),
            "error": None,
        }
    except Exception as exc:
        return {
            "configured": True,
            "connected": False,
            "mode": mode,
            "accountId": None,
            "businessName": None,
            "currency": "USD",
            "publicKeyPresent": bool(pub),
            "error": str(exc)[:240],
        }


def sync_plan_to_stripe(
    *,
    name: str,
    description: str,
    monthly_price_usd: float,
    annual_price_usd: float,
    is_active: bool = True,
    existing_product_id: str | None = None,
    existing_monthly_price_id: str | None = None,
    existing_annual_price_id: str | None = None,
    old_monthly_price_usd: float | None = None,
    old_annual_price_usd: float | None = None,
) -> dict[str, str | None]:
    """Creates or updates a Stripe Product + Monthly/Annual recurring Prices."""
    client = _get_client()
    if not client:
        return {
            "product_id": existing_product_id,
            "monthly_price_id": existing_monthly_price_id,
            "annual_price_id": existing_annual_price_id,
        }

    try:
        if existing_product_id:
            prod = client.products.update(
                existing_product_id,
                params={
                    "name": name,
                    "description": description or f"SentinelScan {name} Plan",
                    "active": is_active,
                },
            )
            product_id = prod.id
        else:
            prod = client.products.create(
                params={
                    "name": name,
                    "description": description or f"SentinelScan {name} Plan",
                    "active": is_active,
                    "metadata": {"source": "sentinelscan_admin"},
                }
            )
            product_id = prod.id

        monthly_price_id = existing_monthly_price_id
        monthly_cents = max(0, int(round(monthly_price_usd * 100)))
        if (
            not monthly_price_id
            or old_monthly_price_usd is None
            or round(old_monthly_price_usd, 2) != round(monthly_price_usd, 2)
        ):
            new_monthly = client.prices.create(
                params={
                    "product": product_id,
                    "unit_amount": monthly_cents,
                    "currency": "usd",
                    "recurring": {"interval": "month"},
                    "metadata": {"cycle": "monthly", "source": "sentinelscan_admin"},
                }
            )
            if monthly_price_id:
                try:
                    client.prices.update(monthly_price_id, params={"active": False})
                except Exception:
                    pass
            monthly_price_id = new_monthly.id

        annual_price_id = existing_annual_price_id
        annual_total_cents = max(0, int(round(annual_price_usd * 12 * 100)))
        if (
            not annual_price_id
            or old_annual_price_usd is None
            or round(old_annual_price_usd, 2) != round(annual_price_usd, 2)
        ):
            new_annual = client.prices.create(
                params={
                    "product": product_id,
                    "unit_amount": annual_total_cents,
                    "currency": "usd",
                    "recurring": {"interval": "year"},
                    "metadata": {"cycle": "annual", "source": "sentinelscan_admin"},
                }
            )
            if annual_price_id:
                try:
                    client.prices.update(annual_price_id, params={"active": False})
                except Exception:
                    pass
            annual_price_id = new_annual.id

        return {
            "product_id": product_id,
            "monthly_price_id": monthly_price_id,
            "annual_price_id": annual_price_id,
        }
    except Exception as exc:
        raise StripeServiceError(f"Stripe plan sync failed: {exc}") from exc


def archive_stripe_product(product_id: str | None) -> None:
    if not product_id:
        return
    client = _get_client()
    if not client:
        return
    try:
        client.products.update(product_id, params={"active": False})
    except Exception as exc:
        raise StripeServiceError(f"Stripe archive failed: {exc}") from exc


def create_stripe_coupon_and_promo(
    *,
    code: str,
    name: str,
    discount_type: str,
    percent_off: float | None,
    amount_off_usd: float | None,
    duration: str,
    duration_in_months: int | None,
    max_redemptions: int | None,
    expires_at: datetime | None,
) -> dict[str, str | None]:
    """Creates a Stripe Coupon + customer-facing Promotion Code."""
    client = _get_client()
    if not client:
        return {"coupon_id": None, "promo_code_id": None}

    try:
        coupon_params: dict[str, Any] = {
            "name": name or code,
            "duration": duration if duration in ("once", "repeating", "forever") else "once",
            "metadata": {"source": "sentinelscan_admin", "code": code},
        }
        if discount_type == "amount":
            coupon_params["amount_off"] = max(1, int(round((amount_off_usd or 1) * 100)))
            coupon_params["currency"] = "usd"
        else:
            coupon_params["percent_off"] = max(1.0, min(100.0, float(percent_off or 10)))

        if coupon_params["duration"] == "repeating":
            coupon_params["duration_in_months"] = max(1, int(duration_in_months or 3))
        if max_redemptions and max_redemptions > 0:
            coupon_params["max_redemptions"] = int(max_redemptions)
        if expires_at:
            ts = int(expires_at.timestamp())
            if ts > int(datetime.now(timezone.utc).timestamp()):
                coupon_params["redeem_by"] = ts

        coupon = client.coupons.create(params=coupon_params)

        promo_params: dict[str, Any] = {
            "promotion": {"type": "coupon", "coupon": coupon.id},
            "code": code.upper().strip(),
            "active": True,
        }
        if max_redemptions and max_redemptions > 0:
            promo_params["max_redemptions"] = int(max_redemptions)
        if expires_at:
            ts = int(expires_at.timestamp())
            if ts > int(datetime.now(timezone.utc).timestamp()):
                promo_params["expires_at"] = ts

        promo_id: str | None = None
        try:
            promo = client.promotion_codes.create(params=promo_params)
            promo_id = promo.id
        except Exception:
            promo_params.pop("promotion", None)
            promo_params["coupon"] = coupon.id
            promo = client.promotion_codes.create(params=promo_params)
            promo_id = promo.id

        return {"coupon_id": coupon.id, "promo_code_id": promo_id}
    except Exception as exc:
        raise StripeServiceError(f"Stripe coupon creation failed: {exc}") from exc


def set_stripe_promo_active(promo_code_id: str | None, active: bool) -> None:
    if not promo_code_id:
        return
    client = _get_client()
    if not client:
        return
    try:
        client.promotion_codes.update(promo_code_id, params={"active": active})
    except Exception as exc:
        raise StripeServiceError(f"Stripe promo toggle failed: {exc}") from exc


def delete_stripe_coupon(coupon_id: str | None, promo_code_id: str | None = None) -> None:
    client = _get_client()
    if not client:
        return
    if promo_code_id:
        try:
            client.promotion_codes.update(promo_code_id, params={"active": False})
        except Exception:
            pass
    if coupon_id:
        try:
            client.coupons.delete(coupon_id)
        except Exception as exc:
            raise StripeServiceError(f"Stripe coupon delete failed: {exc}") from exc


def pull_from_stripe() -> dict[str, list[dict[str, Any]]]:
    """Pulls existing Products+Prices and Coupons+PromoCodes from Stripe."""
    client = _get_client()
    if not client:
        raise StripeServiceError("Stripe secret key is not configured.")

    try:
        products = client.products.list(params={"limit": 50})
        prices = client.prices.list(params={"limit": 100, "active": True})
        coupons = client.coupons.list(params={"limit": 50})
        promos = client.promotion_codes.list(params={"limit": 100})

        prices_by_prod: dict[str, dict[str, Any]] = {}
        for pr in prices.data:
            prod_id = pr.product if isinstance(pr.product, str) else getattr(pr.product, "id", "")
            if not prod_id:
                continue
            rec = getattr(pr, "recurring", None)
            interval = getattr(rec, "interval", None) if rec else None
            amt = (getattr(pr, "unit_amount", 0) or 0) / 100.0
            bucket = prices_by_prod.setdefault(prod_id, {})
            if interval == "month" and "monthly" not in bucket:
                bucket["monthly"] = {"id": pr.id, "usd": amt}
            elif interval == "year" and "annual" not in bucket:
                bucket["annual"] = {"id": pr.id, "usd": round(amt / 12.0, 2)}

        pulled_plans = []
        for p in products.data:
            pb = prices_by_prod.get(p.id, {})
            pulled_plans.append(
                {
                    "stripe_product_id": p.id,
                    "name": p.name,
                    "description": p.description or "",
                    "is_active": bool(p.active),
                    "monthly_price_usd": pb.get("monthly", {}).get("usd", 0.0),
                    "stripe_monthly_price_id": pb.get("monthly", {}).get("id"),
                    "annual_price_usd": pb.get("annual", {}).get("usd", 0.0),
                    "stripe_annual_price_id": pb.get("annual", {}).get("id"),
                }
            )

        promo_by_coupon: dict[str, Any] = {}
        for pm in promos.data:
            c_ref = getattr(pm, "coupon", None)
            cid = c_ref if isinstance(c_ref, str) else getattr(c_ref, "id", None)
            if not cid:
                promo_obj = getattr(pm, "promotion", None)
                c2 = getattr(promo_obj, "coupon", None) if promo_obj else None
                cid = c2 if isinstance(c2, str) else getattr(c2, "id", None)
            if cid and cid not in promo_by_coupon:
                promo_by_coupon[cid] = pm

        pulled_coupons = []
        for c in coupons.data:
            pm = promo_by_coupon.get(c.id)
            code = (
                getattr(pm, "code", None)
                or (c.metadata.get("code") if getattr(c, "metadata", None) else None)
                or c.id[:12].upper()
            )
            pulled_coupons.append(
                {
                    "stripe_coupon_id": c.id,
                    "stripe_promo_code_id": getattr(pm, "id", None),
                    "code": code.upper(),
                    "name": c.name or code,
                    "discount_type": "amount" if c.amount_off else "percent",
                    "percent_off": float(c.percent_off) if c.percent_off else None,
                    "amount_off_usd": round(c.amount_off / 100.0, 2) if c.amount_off else None,
                    "duration": c.duration or "once",
                    "duration_in_months": c.duration_in_months,
                    "max_redemptions": c.max_redemptions,
                    "times_redeemed": c.times_redeemed or 0,
                    "is_active": bool(getattr(pm, "active", True)) and bool(c.valid),
                }
            )

        return {"plans": pulled_plans, "coupons": pulled_coupons}
    except Exception as exc:
        raise StripeServiceError(f"Stripe pull sync failed: {exc}") from exc


def create_stripe_checkout_session(
    *,
    price_id: str,
    customer_email: str,
    success_url: str,
    cancel_url: str,
    promo_code_id: str | None = None,
    metadata: dict[str, str] | None = None,
) -> dict[str, str]:
    client = _get_client()
    if not client:
        raise StripeServiceError("Stripe is not configured.")
    try:
        params: dict[str, Any] = {
            "mode": "subscription",
            "line_items": [{"price": price_id, "quantity": 1}],
            "customer_email": customer_email,
            "success_url": success_url,
            "cancel_url": cancel_url,
            "metadata": metadata or {},
        }
        if promo_code_id:
            params["discounts"] = [{"promotion_code": promo_code_id}]
        else:
            params["allow_promotion_codes"] = True

        session = client.checkout.sessions.create(params=params)
        return {"sessionId": session.id, "checkoutUrl": session.url or ""}
    except Exception as exc:
        raise StripeServiceError(f"Stripe Checkout failed: {exc}") from exc


def retrieve_stripe_checkout_session(session_id: str) -> dict[str, Any]:
    """Retrieves and verifies a Stripe Checkout Session by ID."""
    client = _get_client()
    if not client:
        raise StripeServiceError("Stripe is not configured.")
    try:
        session = client.checkout.sessions.retrieve(session_id)
        meta = dict(getattr(session, "metadata", None) or {})
        amount_total = (getattr(session, "amount_total", 0) or 0) / 100.0
        return {
            "id": session.id,
            "status": getattr(session, "status", None),
            "paymentStatus": getattr(session, "payment_status", None),
            "paid": (
                getattr(session, "payment_status", None) in ("paid", "no_payment_required")
                or getattr(session, "status", None) == "complete"
            ),
            "amountTotalUsd": round(amount_total, 2),
            "customerEmail": getattr(session, "customer_email", None),
            "metadata": meta,
        }
    except Exception as exc:
        raise StripeServiceError(f"Could not verify Stripe Checkout session: {exc}") from exc


def retrieve_stripe_checkout_session(session_id: str) -> dict[str, Any]:
    """Retrieves and verifies a Stripe Checkout Session by ID."""
    client = _get_client()
    if not client:
        raise StripeServiceError("Stripe is not configured.")
    try:
        session = client.checkout.sessions.retrieve(session_id)
        meta = dict(getattr(session, "metadata", None) or {})
        amount_total = (getattr(session, "amount_total", 0) or 0) / 100.0
        return {
            "id": session.id,
            "status": getattr(session, "status", None),
            "paymentStatus": getattr(session, "payment_status", None),
            "paid": (
                getattr(session, "payment_status", None) in ("paid", "no_payment_required")
                or getattr(session, "status", None) == "complete"
            ),
            "amountTotalUsd": round(amount_total, 2),
            "customerEmail": getattr(session, "customer_email", None),
            "metadata": meta,
        }
    except Exception as exc:
        raise StripeServiceError(f"Could not verify Stripe Checkout session: {exc}") from exc

"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { SentinelBrand } from "@/components/layout/app-shell";
import { apiClient } from "@/lib/api-client";

function CompleteSignupInner() {
  const router = useRouter();
  const params = useSearchParams();
  const sessionId = params.get("session_id") || "";

  const [status, setStatus] = useState<"verifying" | "done" | "error">(
    "verifying"
  );
  const [planName, setPlanName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!sessionId) {
      setStatus("error");
      setError("Missing checkout session reference.");
      return;
    }

    let cancelled = false;
    apiClient
      .completePaidRegistration(sessionId)
      .then((res) => {
        if (cancelled) return;
        setPlanName(res.planName);
        setStatus("done");
        setTimeout(() => {
          router.push("/dashboard");
        }, 1200);
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus("error");
        setError(
          err instanceof Error
            ? err.message
            : "Could not verify your checkout payment."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId, router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] px-4">
      <div className="mb-6">
        <SentinelBrand />
      </div>
      <div className="xz-panel w-full max-w-md p-8 text-center">
        {status === "verifying" && (
          <>
            <Loader2 className="mx-auto h-10 w-10 animate-spin text-[#d95d39]" />
            <h1 className="mt-4 text-xl font-extrabold text-[#15191e]">
              Verifying payment...
            </h1>
            <p className="mt-2 text-xs text-[#60646c]">
              Confirming your checkout session and provisioning your account.
            </p>
          </>
        )}

        {status === "done" && (
          <>
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ebf9f2] text-[#0e6b45]">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-[#15191e]">
              Welcome to SentinelScan {planName}!
            </h1>
            <p className="mt-2 text-xs text-[#60646c]">
              Your payment is verified and your account is active. Redirecting
              to your dashboard...
            </p>
          </>
        )}

        {status === "error" && (
          <>
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fef2f2] text-[#b91c1c]">
              <XCircle className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-xl font-extrabold text-[#15191e]">
              Checkout verification failed
            </h1>
            <p className="mt-2 text-xs text-[#b91c1c]">{error}</p>
            <div className="mt-6 flex justify-center gap-3">
              <Link href="/register" className="xz-btn px-5 py-2 text-xs">
                Back to signup
              </Link>
              <Link href="/login" className="xz-btn-secondary px-5 py-2 text-xs">
                Log in
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function RegisterCompletePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--background)]">
          <Loader2 className="h-8 w-8 animate-spin text-[#d95d39]" />
        </div>
      }
    >
      <CompleteSignupInner />
    </Suspense>
  );
}

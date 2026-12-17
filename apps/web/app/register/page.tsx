"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { AuthLayout } from "@/components/layout/auth-layout";
import { apiClient } from "@/lib/api-client";

export default function RegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiClient.createOrganization({
      name: workspace || "My Organization",
      adminName: name || "Security Admin",
      adminEmail: email || "admin@company.com",
    });
    router.push("/team");
  };

  return (
    <AuthLayout
      title="Create your workspace"
      subtitle="Verify your domains and run proof-verified vulnerability scans in minutes."
      footer={
        <>
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-[var(--primary)] hover:underline"
          >
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label
            htmlFor="name"
            className="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
          >
            Full name
          </label>
          <input
            id="name"
            required
            autoComplete="name"
            placeholder="Alex Mercer"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="xz-input w-full px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label
            htmlFor="workspace"
            className="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
          >
            Workspace name
          </label>
          <input
            id="workspace"
            required
            placeholder="Acme Security"
            value={workspace}
            onChange={(e) => setWorkspace(e.target.value)}
            className="xz-input w-full px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label
            htmlFor="email"
            className="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
          >
            Work email
          </label>
          <input
            id="email"
            required
            type="email"
            autoComplete="email"
            placeholder="security@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="xz-input w-full px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label
            htmlFor="password"
            className="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
          >
            Password
          </label>
          <input
            id="password"
            required
            type="password"
            autoComplete="new-password"
            placeholder="Min 12 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="xz-input w-full px-3.5 py-2.5 text-sm"
          />
        </div>

        <button
          type="submit"
          className="xz-btn flex w-full items-center justify-center gap-2 py-2.5 text-sm"
        >
          Get started
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </AuthLayout>
  );
}

"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, MailCheck, Shield } from "lucide-react";
import { forgotPassword } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function ForgotPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams?.get("email") || "");
  const [isLoading, setIsLoading] = useState(false);
  const [sentMessage, setSentMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage("");
    try {
      setSentMessage(await forgotPassword(email.trim()));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not send reset link. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="auth-shell min-h-screen flex items-center justify-center p-6 bg-[#f7f8fb]">
      <div className="w-full max-w-sm slide-up">
        <div className="flex items-center gap-3 mb-10">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center">
            <Shield className="w-4 h-4 text-white" />
          </div>
          <span className="text-xl font-bold text-slate-900">InterviewIQ</span>
        </div>

        {sentMessage ? (
          <section aria-live="polite">
            <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center mb-5">
              <MailCheck className="w-6 h-6 text-emerald-600" />
            </div>
            <h1 className="text-3xl font-bold text-slate-900">Check your email</h1>
            <p className="text-slate-500 mt-2">{sentMessage}</p>
            <p className="text-slate-500 mt-2 text-sm">Didn&apos;t get it? Check spam, or try again in a minute.</p>
          </section>
        ) : (
          <>
            <header className="mb-8">
              <h1 className="text-3xl font-bold text-slate-900">Forgot password?</h1>
              <p className="text-slate-500 mt-1">Enter your account email and we&apos;ll send you a link to choose a new password.</p>
            </header>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-sm font-medium text-slate-700">
                  Email address
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  maxLength={150}
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm"
                  required
                />
              </div>

              <Button
                type="submit"
                className="w-full h-12 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-base"
                disabled={isLoading}
              >
                {isLoading ? "Sending…" : "Send reset link"}
              </Button>

              {errorMessage ? <p className="text-sm font-medium text-red-600">{errorMessage}</p> : null}
            </form>
          </>
        )}

        <button
          type="button"
          onClick={() => router.push("/")}
          className="mt-8 inline-flex items-center gap-1.5 text-sm text-indigo-600 font-semibold hover:text-indigo-700"
        >
          <ArrowLeft className="w-4 h-4" /> Back to sign in
        </button>
      </div>
    </main>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<main className="auth-shell min-h-screen bg-[#f7f8fb]" />}>
      <ForgotPasswordContent />
    </Suspense>
  );
}

"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, ArrowRight, Shield } from "lucide-react";
import { clearSessionHint, hasSessionHint, login, logout, me } from "@/api/auth";
import { acceptInvite, emailsMatch, validateInvite } from "@/api/invite";

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams?.get("inviteToken") || "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [inviteWorkspaceName, setInviteWorkspaceName] = useState("");

  useEffect(() => {
    if (!inviteToken) return;
    let isMounted = true;

    const loadInvite = async () => {
      try {
        const invitation = await validateInvite(inviteToken);
        if (!isMounted) return;
        setInviteWorkspaceName(invitation.workspace?.name || "");
        setEmail((current) => current || invitation.email || "");
      } catch {
        // Keep the login form usable even if the invite token is invalid.
      }
    };

    loadInvite();

    return () => {
      isMounted = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!hasSessionHint()) return;

    const handleExistingSession = async () => {
      try {
        const user = await me();
        if (inviteToken) {
          const invitation = await validateInvite(inviteToken);
          if (!emailsMatch(user.email, invitation.email)) {
            try {
              await logout();
            } catch {
              clearSessionHint();
            }
            setEmail(invitation.email || "");
            return;
          }
          await acceptInvite(inviteToken);
        }

        router.push("/dashboard");
      } catch {
        clearSessionHint();
      }
    };

    handleExistingSession();
  }, [router, inviteToken]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage("");

    try {
      await login({ email, password });

      if (inviteToken) {
        await acceptInvite(inviteToken);
      }

      router.push("/dashboard");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to login. Please try again.";
      setErrorMessage(
        /does not match user/i.test(message)
          ? "This invitation belongs to a different email. Sign in with the invited account."
          : message
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="auth-shell min-h-screen flex">
      {/* Left Panel — Branding */}
      <section className="hidden lg:flex lg:w-1/2 login-gradient relative overflow-hidden items-center justify-center p-12">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 w-72 h-72 rounded-full border border-primary-foreground/20" />
          <div className="absolute bottom-32 right-16 w-96 h-96 rounded-full border border-primary-foreground/10" />
          <div className="absolute top-1/2 left-1/3 w-48 h-48 rounded-full border border-primary-foreground/15" />
        </div>

        <div className="relative z-10 max-w-md">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-10 h-10 rounded-xl bg-amber-400 flex items-center justify-center shadow-lg">
              <Shield className="w-5 h-5 text-amber-900" />
            </div>
            <h1 className="text-2xl font-bold text-white">InterviewIQ</h1>
          </div>
          <h2 className="text-4xl font-bold text-white leading-tight mb-6">
            Standardise your interviews.
            <br />
            Hire with confidence.
          </h2>
          <p className="text-white/65 text-lg leading-relaxed">
            Upload applicant profiles, get AI-driven question sets, and ensure
            every interview is fair, consistent, and insightful.
          </p>
          <p className="text-[10px] leading-tight text-white/65 mt-4">
This website is hosted under a domain recognized by Plaksha University for departmental, research, faculty, student, and event-related digital initiatives. It is affiliated with Plaksha University but does not represent the university’s official position, views, or institutional stance. Plaksha University does not review, verify, or endorse the content published on this site prior to publication and accepts no liability for its accuracy, completeness, or currency. Responsibility for the content, maintenance, and compliance of this site rests entirely with its owner, in accordance with the Plaksha University Website Hosting Policy.</p>
        </div>
      </section>

      {/* Right Panel — Form */}
      <section className="flex-1 flex items-center justify-center p-6 sm:p-12 bg-[#f7f8fb]">
        <div className="w-full max-w-sm slide-up">
          {/* Mobile logo */}
          <div className="flex items-center gap-3 mb-10 lg:hidden">
            <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center">
              <Shield className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="text-xl font-bold text-foreground">InterviewIQ</span>
          </div>

          <header className="mb-8">
            <h2 className="text-3xl font-bold text-slate-900">
              {inviteWorkspaceName ? "Accept invitation" : "Welcome back"}
            </h2>
            <p className="text-slate-500 mt-1">
              {inviteWorkspaceName
                ? `Accepting invitation from ${inviteWorkspaceName}. Sign in to join this organization.`
                : "Sign in to your account to continue"}
            </p>
          </header>

          <form onSubmit={handleLogin} className="space-y-5">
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
                readOnly={!!inviteToken && !!inviteWorkspaceName}
                className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm"
                required
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-sm font-medium text-slate-700">
                  Password
                </Label>
                <button
                  type="button"
                  onClick={() => router.push(email ? `/forgot-password?email=${encodeURIComponent(email)}` : "/forgot-password")}
                  className="text-xs text-indigo-600 hover:text-indigo-700 font-medium transition-colors"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full h-12 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-all duration-200 text-base"
              disabled={isLoading}
            >
              {isLoading ? (
                <span className="cursor-pointer flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  {inviteToken ? "Accepting invitation…" : "Signing in…"}
                </span>
              ) : (
                <span className="cursor-pointer flex items-center gap-2">
                  {inviteToken ? "Accept invitation" : "Sign in"} <ArrowRight className="w-4 h-4" />
                </span>
              )}
            </Button>

            {errorMessage ? (
              <p className="text-sm font-medium text-red-600">{errorMessage}</p>
            ) : null}
          </form>

          {/* Accounts are created by invitation only; invited users without an account set one up here. */}
          {inviteToken ? (
            <p className="mt-8 text-center text-sm text-slate-500">
              Don&apos;t have an account yet?{" "}
              <button
                type="button"
                onClick={() => router.push(`/register?inviteToken=${encodeURIComponent(inviteToken)}`)}
                className="text-indigo-600 font-semibold hover:text-indigo-700 transition-colors"
              >
                Create it from your invitation
              </button>
            </p>
          ) : null}
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="auth-shell min-h-screen flex items-center justify-center">
          <div className="h-10 w-10 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
        </main>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}

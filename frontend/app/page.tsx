"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, ArrowRight } from "lucide-react";
import { clearSessionHint, hasSessionHint, login, logout, me } from "@/api/auth";
import { acceptInvite, emailsMatch, validateInvite } from "@/api/invite";
import Image from "next/image";
import { PlakshaBrand } from "@/components/brand/PlakshaBrand";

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
        <Image
          src="/plaksha-mark-white.png"
          alt=""
          aria-hidden
          width={136}
          height={136}
          className="pointer-events-none absolute -bottom-24 -right-24 h-[28rem] w-[28rem] opacity-[0.07]"
        />

        <div className="relative z-10 max-w-md">
          <PlakshaBrand inverse className="mb-12" />
          <h1 className="text-4xl font-bold text-white leading-tight mb-5">
            Undergraduate admissions interviews
          </h1>
          <p className="text-white/80 text-lg leading-relaxed">
            Review applicants, prepare questions that fit each profile, and run
            fair, consistent interviews for the Plaksha UG programme.
          </p>
          <div className="mt-8 h-1 w-16 rounded-full bg-[#ffc35a]" />
          <p className="text-[10px] leading-tight text-white/60 mt-10">
This website is hosted under a domain recognized by Plaksha University for departmental, research, faculty, student, and event-related digital initiatives. It is affiliated with Plaksha University but does not represent the university’s official position, views, or institutional stance. Plaksha University does not review, verify, or endorse the content published on this site prior to publication and accepts no liability for its accuracy, completeness, or currency. Responsibility for the content, maintenance, and compliance of this site rests entirely with its owner, in accordance with the Plaksha University Website Hosting Policy.</p>
        </div>
      </section>

      {/* Right Panel — Form */}
      <section className="flex-1 flex items-center justify-center p-6 sm:p-12 bg-background">
        <div className="w-full max-w-sm slide-up">
          {/* Mobile logo */}
          <PlakshaBrand className="mb-10 lg:hidden" />

          <header className="mb-8">
            <h2 className="text-3xl font-bold text-slate-900">
              {inviteWorkspaceName ? "Accept invitation" : "Sign in"}
            </h2>
            <p className="text-slate-500 mt-1">
              {inviteWorkspaceName
                ? `Accepting invitation from ${inviteWorkspaceName}. Sign in to join this organization.`
                : "Use your Plaksha account to continue."}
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
                placeholder="name@plaksha.edu.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={!!inviteToken && !!inviteWorkspaceName}
                className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-primary rounded-lg shadow-sm"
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
                  className="text-xs text-primary hover:text-primary/80 font-medium transition-colors"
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
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-primary rounded-lg shadow-sm pr-10"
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
              className="w-full h-12 font-semibold bg-primary hover:bg-primary/90 text-white rounded-lg transition-all duration-200 text-base"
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

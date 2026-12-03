"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Shield } from "lucide-react";
import { clearSessionHint, hasSessionHint, logout, me, register } from "@/api/auth";
import { acceptInvite, emailsMatch, validateInvite } from "@/api/invite";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordRequirements } from "@/components/ui/password-requirements";
import { isPasswordValid, PASSWORD_MAX_LENGTH, PASSWORD_POLICY_ERROR } from "@/lib/passwordPolicy";

function RegisterPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams?.get("inviteToken") || "";
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [inviteWorkspaceName, setInviteWorkspaceName] = useState<string | null>(null);
  const [inviteInviter, setInviteInviter] = useState<string | null>(null);

  // Sign-up is invitation-only: without an invite token there is nothing to do here.
  useEffect(() => {
    if (!inviteToken) router.replace("/");
  }, [inviteToken, router]);

  useEffect(() => {
    if (!inviteToken) return;
    let isMounted = true;

    const loadInvite = async () => {
      try {
        const data = await validateInvite(inviteToken);
        if (!isMounted) return;
        setEmail(data.email);
        setInviteWorkspaceName(data.workspace.name);
        setInviteInviter(data.invitedBy?.name || null);
      } catch (error) {
        if (!isMounted) return;
        const message = error instanceof Error ? error.message : "Invalid invitation";
        setErrorMessage(message);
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

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!isPasswordValid(password)) {
      setErrorMessage(PASSWORD_POLICY_ERROR);
      setIsLoading(false);
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsLoading(true);

    try {
      await register(
        inviteToken
          ? { email, password, inviteToken, name: name || email.split("@")[0] }
          : { name, organizationName, email, password }
      );
      router.push("/dashboard");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to create account. Please try again.";
      setErrorMessage(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="auth-shell min-h-screen flex">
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

      <section className="flex-1 flex items-center justify-center p-6 sm:p-12 bg-[#f7f8fb]">
        <div className="w-full max-w-sm slide-up">
          <div className="flex items-center gap-3 mb-10 lg:hidden">
            <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center">
              <Shield className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="text-xl font-bold text-foreground">InterviewIQ</span>
          </div>

          <header className="mb-8">
            <h2 className="text-3xl font-bold text-slate-900">
              {inviteWorkspaceName ? "Accept invitation" : "Create your account"}
            </h2>
            <p className="text-slate-500 mt-1">
              {inviteWorkspaceName
                ? `Accepting invitation from ${inviteWorkspaceName}${inviteInviter ? ` (invited by ${inviteInviter})` : ""}. Set a password to join this organization. A new organization will not be created.`
                : "Create your account to get started"}
            </p>
          </header>

          <form onSubmit={handleRegister} className="space-y-5">
            {!inviteToken ? (
              <div className="space-y-2">
                <Label htmlFor="name" className="text-sm font-medium text-slate-700">
                  Full name
                </Label>
                <Input
                  id="name"
                  type="text"
                  placeholder="Jane Doe"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm"
                  required
                />
              </div>
            ) : null}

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

            {inviteToken && inviteWorkspaceName ? (
              <div className="space-y-2">
                <Label htmlFor="organizationName" className="text-sm font-medium text-slate-700">
                  Organization (from invitation)
                </Label>
                <Input
                  id="organizationName"
                  type="text"
                  value={inviteWorkspaceName}
                  readOnly
                  className="h-12 bg-slate-50 text-slate-900 border-slate-200 rounded-lg shadow-sm"
                />
                <p className="text-xs text-slate-500">You are joining this existing organization.</p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="organizationName" className="text-sm font-medium text-slate-700">
                  Organization name
                </Label>
                <Input
                  id="organizationName"
                  type="text"
                  placeholder="Acme Inc."
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm"
                  required
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="password" className="text-sm font-medium text-slate-700">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm pr-10"
                  required
                  autoComplete="new-password"
                  maxLength={PASSWORD_MAX_LENGTH}
                  aria-describedby="password-requirements"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div id="password-requirements">
                <PasswordRequirements password={password} className="text-slate-600 pt-1" />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="text-sm font-medium text-slate-700">
                Confirm password
              </Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm pr-10"
                  required
                  autoComplete="new-password"
                  maxLength={PASSWORD_MAX_LENGTH}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full h-12 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg transition-all duration-200 text-base"
              disabled={isLoading}
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  {inviteToken ? "Accepting invitation..." : "Creating account..."}
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  {inviteToken ? "Accept invitation" : "Create account"} <ArrowRight className="w-4 h-4" />
                </span>
              )}
            </Button>

            {errorMessage ? <p className="text-sm font-medium text-red-600">{errorMessage}</p> : null}
          </form>

          <p className="mt-8 text-center text-sm text-slate-500">
            Already have an account?{" "}
            <button
              type="button"
              onClick={() => router.push(inviteToken ? `/?inviteToken=${inviteToken}` : "/")}
              className="cursor-pointer text-indigo-600 font-semibold hover:text-indigo-700 transition-colors"
            >
              Sign in
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <main className="auth-shell min-h-screen flex items-center justify-center">
          <div className="h-10 w-10 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
        </main>
      }
    >
      <RegisterPageContent />
    </Suspense>
  );
}

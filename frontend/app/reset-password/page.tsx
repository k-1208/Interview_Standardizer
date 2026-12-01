"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Shield } from "lucide-react";
import { resetPassword } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordRequirements } from "@/components/ui/password-requirements";
import { isPasswordValid, PASSWORD_MAX_LENGTH, PASSWORD_POLICY_ERROR } from "@/lib/passwordPolicy";

/** The emailed link carries the token in the URL fragment (#token=…), which is never sent to servers. */
const readTokenFromHash = () => {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token") || "";
};

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    setToken(readTokenFromHash());
    // Drop the token from the address bar and browser history once read.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    if (!isPasswordValid(password)) {
      setErrorMessage(PASSWORD_POLICY_ERROR);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }
    setIsLoading(true);
    try {
      await resetPassword(token || "", password);
      setDone(true);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not reset password. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass =
    "h-12 bg-white text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-indigo-500 rounded-lg shadow-sm";

  return (
    <main className="auth-shell min-h-screen flex items-center justify-center p-6 bg-[#f7f8fb]">
      <div className="w-full max-w-sm slide-up">
        <div className="flex items-center gap-3 mb-10">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 flex items-center justify-center">
            <Shield className="w-4 h-4 text-white" />
          </div>
          <span className="text-xl font-bold text-slate-900">InterviewIQ</span>
        </div>

        {done ? (
          <section aria-live="polite">
            <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center mb-5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
            </div>
            <h1 className="text-3xl font-bold text-slate-900">Password updated</h1>
            <p className="text-slate-500 mt-2">
              You&apos;ve been signed out on all devices. Sign in with your new password.
            </p>
            <Button
              type="button"
              onClick={() => router.push("/")}
              className="w-full h-12 mt-8 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-base"
            >
              Sign in
            </Button>
          </section>
        ) : token === "" ? (
          <section>
            <h1 className="text-3xl font-bold text-slate-900">Link not valid</h1>
            <p className="text-slate-500 mt-2">
              This reset link is incomplete or has already been used. Request a new one and use the latest email.
            </p>
            <Button
              type="button"
              onClick={() => router.push("/forgot-password")}
              className="w-full h-12 mt-8 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-base"
            >
              Request a new link
            </Button>
          </section>
        ) : (
          <>
            <header className="mb-8">
              <h1 className="text-3xl font-bold text-slate-900">Choose a new password</h1>
              <p className="text-slate-500 mt-1">This signs you out everywhere else.</p>
            </header>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="password" className="text-sm font-medium text-slate-700">
                  New password
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    maxLength={PASSWORD_MAX_LENGTH}
                    aria-describedby="password-requirements"
                    className={`${inputClass} pr-10`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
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
                  Confirm new password
                </Label>
                <Input
                  id="confirmPassword"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  maxLength={PASSWORD_MAX_LENGTH}
                  className={inputClass}
                  required
                />
              </div>

              <Button
                type="submit"
                className="w-full h-12 font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-base"
                disabled={isLoading || token === null}
              >
                {isLoading ? "Saving…" : "Set new password"}
              </Button>

              {errorMessage ? <p className="text-sm font-medium text-red-600">{errorMessage}</p> : null}
            </form>
          </>
        )}

        {!done ? (
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-8 inline-flex items-center gap-1.5 text-sm text-indigo-600 font-semibold hover:text-indigo-700"
          >
            <ArrowLeft className="w-4 h-4" /> Back to sign in
          </button>
        ) : null}
      </div>
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { acceptInvite, emailsMatch, registerFromInvite, validateInvite, type InviteDetails } from "@/api/invite";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordRequirements } from "@/components/ui/password-requirements";
import { isPasswordValid, PASSWORD_MAX_LENGTH, PASSWORD_POLICY_ERROR } from "@/lib/passwordPolicy";
import { clearSessionHint, hasSessionHint, logout, me } from "@/api/auth";

export default function InviteTokenPage() {
  const params = useParams();
  const router = useRouter();
  const token = Array.isArray(params?.token) ? params.token[0] : params?.token;

  const [invite, setInvite] = useState<InviteDetails | null>(null);
  const [currentEmail, setCurrentEmail] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isAccepting, setIsAccepting] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formError, setFormError] = useState("");

  const accountMatchesInvite = emailsMatch(currentEmail, invite?.email);
  const needsNewAccount = Boolean(invite && !invite.accountExists);

  useEffect(() => {
    if (!token) return;
    let isMounted = true;

    const loadInvite = async () => {
      try {
        const data = await validateInvite(token);
        if (!isMounted) return;
        setInvite(data);

        if (hasSessionHint()) {
          try {
            const user = await me();
            if (!isMounted) return;

            if (emailsMatch(user.email, data.email)) {
              await acceptInvite(token);
              router.push("/dashboard");
              return;
            }

            try {
              await logout();
            } catch {
              clearSessionHint();
            }
            if (isMounted) setCurrentEmail(null);
          } catch {
            clearSessionHint();
            if (isMounted) setCurrentEmail(null);
          }
        }
      } catch (error) {
        if (isMounted) {
          const message = error instanceof Error ? error.message : "Invalid invitation";
          setErrorMessage(message);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    loadInvite();

    return () => {
      isMounted = false;
    };
  }, [token, router]);

  const handleAccept = async () => {
    if (!token) return;
    setIsAccepting(true);
    setErrorMessage("");

    try {
      await acceptInvite(token);
      router.push("/dashboard");
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/does not match user/i.test(message)) {
        try {
          await logout();
        } catch {
          clearSessionHint();
        }
        setCurrentEmail(null);
        setErrorMessage("");
        return;
      }
      setErrorMessage(message || "Couldn't accept this invitation. Please try again.");
    } finally {
      setIsAccepting(false);
    }
  };

  const handleRegister = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) return;
    if (!isPasswordValid(password)) return setFormError(PASSWORD_POLICY_ERROR);
    if (password !== confirmPassword) return setFormError("Passwords do not match.");
    setIsAccepting(true);
    setFormError("");
    try {
      await registerFromInvite(token, name, password);
      router.push("/dashboard");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not create your account. Please try again.");
    } finally {
      setIsAccepting(false);
    }
  };

  const handleLogin = () => {
    if (!token) return;
    router.push(`/?inviteToken=${token}`);
  };

  return (
    <main className="auth-shell min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-8" style={{ boxShadow: "var(--shadow-sm)" }}>
        <h1 className="text-2xl font-semibold text-foreground">Accept invitation</h1>
        <p className="text-sm text-muted-foreground mt-2">
          {invite
            ? `Accepting invitation from ${invite.workspace.name}. You will join this organization as ${invite.role.replace("_", " ")}. A new organization will not be created.`
            : "We are validating your invitation."}
        </p>

        <div className="mt-6 space-y-3">
          {isLoading ? (
            <div className="text-sm text-muted-foreground">Loading invitation...</div>
          ) : errorMessage ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorMessage}
            </div>
          ) : null}
        </div>

        {invite ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg border border-border/70 bg-background p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Organization (from invitation)</span>
                <span className="text-sm font-medium text-foreground">{invite.workspace.name}</span>
              </div>
              <div className="flex items-center justify-between mt-2">
                <span className="text-xs text-muted-foreground">Invited by</span>
                <span className="text-sm text-foreground">{invite.invitedBy?.name || "Team"}</span>
              </div>
              <div className="flex items-center justify-between mt-2">
                <span className="text-xs text-muted-foreground">Email</span>
                <span className="text-sm text-foreground">{invite.email}</span>
              </div>
            </div>

            {accountMatchesInvite ? (
              <button
                className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                onClick={handleAccept}
                disabled={isAccepting}
              >
                {isAccepting ? "Accepting invitation..." : `Accept invitation from ${invite.workspace.name}`}
              </button>
            ) : needsNewAccount ? (
              <div className="space-y-3">
                <form onSubmit={handleRegister} className="space-y-4">
                  <p className="text-sm text-muted-foreground">Create your account to join {invite.workspace.name}.</p>
                  <div className="space-y-2">
                    <Label htmlFor="name">Full name</Label>
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} aria-describedby="password-requirements" required
                    />
                    <div id="password-requirements">
                      <PasswordRequirements password={password} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword">Confirm password</Label>
                    <Input
                      id="confirmPassword" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} required
                    />
                  </div>
                  {formError ? <p role="alert" className="text-sm font-medium text-red-600">{formError}</p> : null}
                  <button
                    type="submit"
                    className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
                    disabled={isAccepting}
                  >
                    {isAccepting ? "Creating account..." : "Create account and join"}
                  </button>
                </form>
                <button
                  type="button"
                  className="w-full text-sm text-muted-foreground hover:text-foreground"
                  onClick={handleLogin}
                >
                  Already have an account? Sign in
                </button>
              </div>
            ) : (
              <button
                className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                onClick={handleLogin}
              >
                Sign in to accept invitation
              </button>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}

import { useNavigate } from "@tanstack/react-router";
import type { SignInStep } from "@nova/api-client";
import { lazy, Suspense, useState } from "react";
import { settleSignIn } from "../../lib/authStore";
import { CredentialsStep } from "./CredentialsStep";
import { EnrollStep } from "./EnrollStep";
import { NewPasswordStep } from "./NewPasswordStep";
import { RecoveryCodes } from "./RecoveryCodes";
import { SignInLayout } from "./SignInLayout";
import { TotpStep } from "./TotpStep";

type Step =
  | { kind: "credentials" }
  | { kind: "password"; challengeToken: string }
  | { kind: "enroll"; challengeToken: string }
  | { kind: "totp"; challengeToken: string }
  | { kind: "recovery"; codes: string[] };

// Checked locally, not imported from `authStore.ts`: Vite replaces `import.meta.env.*`
// with a literal in every file, but only a literal computed in *this* file folds the
// ternary away at build time and drops the `import()` with it (verified against the
// built `dist/`: a cross-module `isDemoMode` import left the dead branch in place and
// shipped `demo/accounts.ts` into every build). A real build (no `VITE_DEMO`) must
// never pull the fictional roster in.
const DEMO_MODE = (import.meta.env.VITE_DEMO as string | undefined) === "1";
const DemoHint = DEMO_MODE
  ? lazy(() => import("../../demo/DemoHint").then((m) => ({ default: m.DemoHint })))
  : null;

/** `/sign-in`: login, forced password change, TOTP enrolment, the code, then the cabinet. */
export function SignIn() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ kind: "credentials" });

  async function handleOutcome(outcome: SignInStep): Promise<void> {
    if (outcome.status === "ok") {
      await settleSignIn(outcome);
      if (outcome.recovery_codes) setStep({ kind: "recovery", codes: outcome.recovery_codes });
      else await navigate({ to: "/" });
      return;
    }
    const challengeToken = outcome.challenge_token;
    if (!challengeToken) return; // every non-"ok" status carries one
    if (outcome.status === "password_change_required") {
      setStep({ kind: "password", challengeToken });
    } else if (outcome.status === "totp_enrollment_required") {
      setStep({ kind: "enroll", challengeToken });
    } else {
      setStep({ kind: "totp", challengeToken });
    }
  }

  return (
    <SignInLayout>
      {step.kind === "credentials" && <CredentialsStep onDone={handleOutcome} />}
      {step.kind === "password" && (
        <NewPasswordStep challengeToken={step.challengeToken} onDone={handleOutcome} />
      )}
      {step.kind === "enroll" && (
        <EnrollStep challengeToken={step.challengeToken} onDone={handleOutcome} />
      )}
      {step.kind === "totp" && (
        <TotpStep challengeToken={step.challengeToken} onDone={handleOutcome} />
      )}
      {step.kind === "recovery" && (
        <RecoveryCodes codes={step.codes} onContinue={() => void navigate({ to: "/" })} />
      )}
      {DemoHint && (
        <Suspense fallback={null}>
          <DemoHint />
        </Suspense>
      )}
    </SignInLayout>
  );
}

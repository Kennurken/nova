import { withReload } from "../../lib/chunkReload";
import { useNavigate } from "@tanstack/react-router";
import type { SignInStep } from "@nova/api-client";
import { lazy, Suspense, useState } from "react";
import { settleSignIn } from "../../lib/authStore";
import { CredentialsStep } from "./CredentialsStep";
import { EnrollStep } from "./EnrollStep";
import { NewPasswordStep } from "./NewPasswordStep";
import { RecoveryCodes } from "./RecoveryCodes";
import { SignInLayout } from "./SignInLayout";
import { DemoHintPlaceholder, QuickSignInPlaceholder } from "./DemoPlaceholders";
import {
  SHOWCASE_ENABLED,
  SHOWCASE_TOTP_ENABLED,
  ShowcaseSignIn,
  ShowcaseTotpCode,
} from "./ShowcaseSignIn";
import { StepStage, type StageDirection } from "./StepStage";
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
  ? lazy(withReload(() => import("../../demo/DemoHint").then((m) => ({ default: m.DemoHint }))))
  : null;
const QuickSignIn = DEMO_MODE
  ? lazy(
      withReload(() => import("../../demo/QuickSignIn").then((m) => ({ default: m.QuickSignIn }))),
    )
  : null;
const DemoTotpCode = DEMO_MODE
  ? lazy(
      withReload(() => import("../../demo/QuickSignIn").then((m) => ({ default: m.DemoTotpCode }))),
    )
  : null;

/** Position in the flow: a higher one is "forward" for the step motion. */
const ORDER: Record<Step["kind"], number> = {
  credentials: 0,
  password: 1,
  enroll: 2,
  totp: 3,
  recovery: 4,
};

function stepKey(step: Step): string {
  return "challengeToken" in step ? `${step.kind}:${step.challengeToken}` : step.kind;
}

/** `/sign-in`: login, forced password change, TOTP enrolment, the code, then the cabinet. */
export function SignIn() {
  const navigate = useNavigate();
  const [stage, setStage] = useState<{ step: Step; direction: StageDirection }>({
    step: { kind: "credentials" },
    direction: "forward",
  });
  const [login, setLogin] = useState("");

  const setStep = (next: Step) =>
    setStage((previous) => ({
      step: next,
      direction: ORDER[next.kind] >= ORDER[previous.step.kind] ? "forward" : "back",
    }));
  const restart = () => setStep({ kind: "credentials" });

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

  const renderStep = (step: Step) => {
    switch (step.kind) {
      case "credentials":
        return (
          <CredentialsStep
            onDone={handleOutcome}
            onLogin={setLogin}
            renderQuickSignIn={
              QuickSignIn
                ? (current, fill) => (
                    <Suspense fallback={<QuickSignInPlaceholder />}>
                      <QuickSignIn login={current} onPick={fill} />
                    </Suspense>
                  )
                : SHOWCASE_ENABLED
                  ? (current, fill) => <ShowcaseSignIn login={current} onPick={fill} />
                  : undefined
            }
          />
        );
      case "password":
        return (
          <NewPasswordStep
            challengeToken={step.challengeToken}
            onDone={handleOutcome}
            onBack={restart}
          />
        );
      case "enroll":
        return (
          <EnrollStep
            challengeToken={step.challengeToken}
            onDone={handleOutcome}
            onBack={restart}
          />
        );
      case "totp":
        return (
          <TotpStep
            challengeToken={step.challengeToken}
            onDone={handleOutcome}
            onBack={restart}
            renderCodeHint={
              DemoTotpCode
                ? (fill) => (
                    <Suspense fallback={null}>
                      <DemoTotpCode login={login} onFill={fill} />
                    </Suspense>
                  )
                : SHOWCASE_TOTP_ENABLED
                  ? (fill) => <ShowcaseTotpCode login={login} onFill={fill} />
                  : undefined
            }
          />
        );
      case "recovery":
        return <RecoveryCodes codes={step.codes} onContinue={() => void navigate({ to: "/" })} />;
    }
  };

  return (
    <SignInLayout>
      <StepStage
        step={stage.step}
        stepKey={stepKey(stage.step)}
        direction={stage.direction}
        render={renderStep}
      />
      {DemoHint && (
        <Suspense fallback={<DemoHintPlaceholder />}>
          <DemoHint />
        </Suspense>
      )}
    </SignInLayout>
  );
}

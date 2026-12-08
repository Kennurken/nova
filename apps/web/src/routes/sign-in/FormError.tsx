import { useEffect, useId, useRef, type ReactNode } from "react";
import { animate } from "../../lib/motion";
import { AlertIcon } from "../../ui/icons";

/** Three 4 px swings, 300 ms; skipped under reduced motion (`animate` drops non-opacity keyframes). */
const SHAKE: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-4px)" },
  { transform: "translateX(4px)" },
  { transform: "translateX(-4px)" },
  { transform: "translateX(4px)" },
  { transform: "translateX(-4px)" },
  { transform: "translateX(4px)" },
  { transform: "translateX(0)" },
];

function ErrorMessage({ children }: { children: ReactNode }) {
  const id = useId();
  const ref = useRef<HTMLParagraphElement>(null);

  // Every time an error appears: mark the form's fields (the API never says which one was
  // wrong), tie them to the message and shake the form once.
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const fields = [...form.querySelectorAll<HTMLInputElement>("input:not([type=hidden])")];
    for (const field of fields) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute(
        "aria-describedby",
        [field.getAttribute("aria-describedby"), id].filter(Boolean).join(" "),
      );
    }
    const shake = animate(form, SHAKE, { duration: 300, easing: "inOut" });
    return () => {
      shake?.cancel();
      for (const field of fields) {
        field.removeAttribute("aria-invalid");
        const rest = (field.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .filter((part) => part && part !== id)
          .join(" ");
        if (rest) field.setAttribute("aria-describedby", rest);
        else field.removeAttribute("aria-describedby");
      }
    };
  }, [id]);

  return (
    <p
      ref={ref}
      id={id}
      role="alert"
      className="flex items-start gap-6 text-small font-medium text-busy"
    >
      <span className="flex h-lh shrink-0 items-center">
        <AlertIcon />
      </span>
      <span>{children}</span>
    </p>
  );
}

/** A step-level error under the form, not tied to one field: the API never says which part was wrong. */
export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <ErrorMessage>{children}</ErrorMessage>;
}

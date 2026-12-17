import { useRef, useState } from "react";
import { profilesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { squarePhoto } from "../../lib/photo";
import { Avatar } from "../../ui/Avatar";
import { Button } from "../../ui/Button";
import { Panel } from "../../ui/Panel";
import { toast } from "../../ui/Toast";

/** The photo is saved at once, apart from the text: there is nothing to proofread in it. */
export function PhotoField({
  name,
  photo,
  onChange,
}: {
  name: string;
  photo: string | null;
  onChange: (photo: string | null) => void;
}) {
  const { t } = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy("save");
    try {
      const small = await squarePhoto(file).catch(() => null);
      if (small === null) {
        setError(t("profile.photoUnreadable"));
        return;
      }
      onChange((await profilesApi.savePhoto(small)).photo);
      toast(t("profile.photoSaved"), { key: "photo" });
    } catch {
      setError(t("profile.photoFailed"));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setError(null);
    setBusy("remove");
    try {
      await profilesApi.removePhoto();
      onChange(null);
      toast(t("profile.photoRemoved"), { key: "photo" });
      pick.current?.focus(); // the button just pressed is gone
    } catch {
      setError(t("profile.photoFailed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel title={t("profile.photo")} padded>
      <div className="flex items-start gap-16">
        <Avatar name={name} photo={photo} className="w-[72px]" />
        <div className="grid min-w-0 gap-8">
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            aria-label={t("profile.photo")}
            onChange={(event) => {
              void choose(event.target.files?.[0]);
              event.target.value = ""; // the same file can be picked again
            }}
          />
          <div className="flex flex-wrap gap-8">
            <Button
              ref={pick}
              variant="secondary"
              loading={busy === "save"}
              disabled={busy === "remove"}
              onClick={() => input.current?.click()}
            >
              {t(photo ? "profile.photoReplace" : "profile.photoAdd")}
            </Button>
            {photo ? (
              <Button
                variant="quiet"
                loading={busy === "remove"}
                disabled={busy === "save"}
                onClick={() => void remove()}
              >
                {t("profile.photoRemove")}
              </Button>
            ) : null}
          </div>
          <p className="text-small text-sub">{t("profile.photoHint")}</p>
          <p role="alert" className="text-small font-medium text-busy empty:hidden">
            {error}
          </p>
        </div>
      </div>
    </Panel>
  );
}

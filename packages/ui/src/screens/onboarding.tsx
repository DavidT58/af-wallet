import { useState, type FormEvent } from "react";
import {
  createVault,
  deriveAccountMeta,
  generateMnemonic,
  normalizeMnemonic,
  validateMnemonic,
} from "@af-wallet/core";
import { ArrowLeft, Loader2 } from "lucide-react";

import { Alert, AlertDescription } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Checkbox } from "../components/ui/checkbox";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { cn } from "../lib/utils";
import { useWalletCtx } from "../wallet-context";

type Step = "welcome" | "reveal" | "verify" | "restore" | "password";

const VERIFY_COUNT = 3;
const MNEMONIC_LENGTHS = [12, 15, 18, 21, 24];

function pickPositions(wordCount: number): number[] {
  const picked = new Set<number>();
  while (picked.size < VERIFY_COUNT) {
    picked.add(Math.floor(Math.random() * wordCount));
  }
  return [...picked].sort((a, b) => a - b);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function StepHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="ghost"
        size="icon"
        className="-ml-1 h-7 w-7"
        aria-label="Back"
        onClick={onBack}
      >
        <ArrowLeft className="h-4 w-4" />
      </Button>
      <CardTitle>{title}</CardTitle>
    </div>
  );
}

export function Onboarding() {
  const { mainStore, walletStore, unlock } = useWalletCtx();

  const [step, setStep] = useState<Step>("welcome");
  const [mode, setMode] = useState<"create" | "restore">("create");
  const [mnemonic, setMnemonic] = useState("");
  const [saved, setSaved] = useState(false);
  const [positions, setPositions] = useState<number[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [restoreText, setRestoreText] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const words = mnemonic === "" ? [] : mnemonic.split(" ");

  function startCreate() {
    setMode("create");
    setMnemonic(generateMnemonic());
    setSaved(false);
    setStep("reveal");
  }

  function startRestore() {
    setMode("restore");
    setRestoreText("");
    setStep("restore");
  }

  function startVerify() {
    setPositions(pickPositions(words.length));
    setAnswers(Array<string>(VERIFY_COUNT).fill(""));
    setVerifyError(null);
    setStep("verify");
  }

  function goToPassword() {
    setPassword("");
    setConfirm("");
    setCreateError(null);
    setStep("password");
  }

  function onVerifySubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const allMatch = positions.every(
      (pos, i) => (answers[i] ?? "").trim().toLowerCase() === words[pos],
    );
    if (!allMatch) {
      // Re-randomize so the user can't brute-force one position at a time.
      setPositions(pickPositions(words.length));
      setAnswers(Array<string>(VERIFY_COUNT).fill(""));
      setVerifyError(
        "Those words don't match your phrase. New positions were picked — check your backup and try again.",
      );
      return;
    }
    goToPassword();
  }

  const normalizedRestore = normalizeMnemonic(restoreText);
  const restoreWordCount =
    normalizedRestore === "" ? 0 : normalizedRestore.split(" ").length;
  const restoreLengthOk = MNEMONIC_LENGTHS.includes(restoreWordCount);
  const restoreValid = restoreLengthOk && validateMnemonic(normalizedRestore);

  function onRestoreContinue() {
    setMnemonic(normalizedRestore);
    goToPassword();
  }

  const passwordOk = password.length >= 8;
  const confirmOk = confirm.length > 0 && confirm === password;

  async function onPasswordSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!passwordOk || !confirmOk || busy) return;
    setBusy(true);
    setCreateError(null);
    try {
      await createVault(mnemonic, password, mainStore);
      const first = await deriveAccountMeta(mnemonic, 0, "Account 1");
      await walletStore.saveAccounts([first]);
      unlock(mnemonic);
    } catch (err) {
      setCreateError(`Could not create the wallet: ${errorText(err)}`);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center p-4">
      {step === "welcome" && (
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>Apex Fusion Wallet</CardTitle>
            <CardDescription>
              Prime, Vector, Nexus and Base — one wallet, one recovery phrase.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button onClick={startCreate}>Create new wallet</Button>
            <Button variant="outline" onClick={startRestore}>
              Restore existing wallet
            </Button>
          </CardContent>
        </Card>
      )}

      {step === "reveal" && (
        <Card className="w-full max-w-sm">
          <CardHeader>
            <StepHeader
              title="Your recovery phrase"
              onBack={() => {
                setMnemonic("");
                setStep("welcome");
              }}
            />
            <CardDescription>
              Write these 24 words down in order and store them offline. Anyone
              with this phrase can spend your funds.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ol className="grid grid-cols-3 gap-1.5">
              {words.map((word, i) => (
                <li
                  key={i}
                  className="flex items-baseline gap-1 rounded-md bg-muted px-1.5 py-1"
                >
                  <span className="w-4 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                    {i + 1}
                  </span>
                  <span className="truncate font-mono text-xs">{word}</span>
                </li>
              ))}
            </ol>
            <div className="flex items-start gap-2">
              <Checkbox
                id="phrase-saved"
                checked={saved}
                onCheckedChange={(v) => setSaved(v === true)}
                className="mt-0.5"
              />
              <Label
                htmlFor="phrase-saved"
                className="font-normal leading-snug"
              >
                I wrote down my recovery phrase and stored it somewhere safe.
              </Label>
            </div>
            <Button className="w-full" disabled={!saved} onClick={startVerify}>
              Continue
            </Button>
          </CardContent>
        </Card>
      )}

      {step === "verify" && (
        <Card className="w-full max-w-sm">
          <CardHeader>
            <StepHeader title="Verify your backup" onBack={() => setStep("reveal")} />
            <CardDescription>
              Enter the requested words from your recovery phrase.
            </CardDescription>
          </CardHeader>
          <form onSubmit={onVerifySubmit}>
            <CardContent className="space-y-4">
              {verifyError && (
                <Alert variant="destructive">
                  <AlertDescription>{verifyError}</AlertDescription>
                </Alert>
              )}
              {positions.map((pos, i) => (
                <div key={pos} className="space-y-1.5">
                  <Label htmlFor={`verify-word-${pos}`}>Word #{pos + 1}</Label>
                  <Input
                    id={`verify-word-${pos}`}
                    value={answers[i]}
                    onChange={(e) =>
                      setAnswers(answers.map((a, j) => (j === i ? e.target.value : a)))
                    }
                    autoFocus={i === 0}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="font-mono"
                  />
                </div>
              ))}
              <Button
                type="submit"
                className="w-full"
                disabled={answers.some((a) => a.trim() === "")}
              >
                Continue
              </Button>
            </CardContent>
          </form>
        </Card>
      )}

      {step === "restore" && (
        <Card className="w-full max-w-sm">
          <CardHeader>
            <StepHeader title="Restore wallet" onBack={() => setStep("welcome")} />
            <CardDescription>
              Enter your recovery phrase, words separated by spaces.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Textarea
              rows={4}
              value={restoreText}
              onChange={(e) => setRestoreText(e.target.value)}
              placeholder="Enter 12–24 words…"
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="font-mono text-xs"
            />
            {restoreWordCount === 0 ? (
              <p className="text-xs text-muted-foreground">
                Paste or type the 12–24 word phrase you backed up.
              </p>
            ) : restoreValid ? (
              <p className="text-xs text-emerald-500">
                Valid recovery phrase ({restoreWordCount} words).
              </p>
            ) : restoreLengthOk ? (
              <p className="text-xs text-destructive">
                Not a valid recovery phrase — check for typos or wrong word order.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {restoreWordCount} of 12, 15, 18, 21 or 24 words.
              </p>
            )}
            <Button
              className="w-full"
              disabled={!restoreValid}
              onClick={onRestoreContinue}
            >
              Continue
            </Button>
          </CardContent>
        </Card>
      )}

      {step === "password" && (
        <Card className="w-full max-w-sm">
          <CardHeader>
            <StepHeader
              title="Set a password"
              onBack={() => setStep(mode === "create" ? "verify" : "restore")}
            />
            <CardDescription>
              Encrypts your recovery phrase on this device. You'll need it every
              time you unlock the wallet.
            </CardDescription>
          </CardHeader>
          <form onSubmit={onPasswordSubmit}>
            <CardContent className="space-y-4">
              {createError && (
                <Alert variant="destructive">
                  <AlertDescription>{createError}</AlertDescription>
                </Alert>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="new-password">Password</Label>
                <Input
                  id="new-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  autoComplete="new-password"
                />
                <p
                  className={cn(
                    "text-xs",
                    password.length > 0 && !passwordOk
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  At least 8 characters.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-password">Confirm password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                />
                {confirm.length > 0 && !confirmOk && (
                  <p className="text-xs text-destructive">Passwords don't match.</p>
                )}
              </div>
              <Button
                type="submit"
                className="w-full"
                disabled={!passwordOk || !confirmOk || busy}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "create" ? "Create wallet" : "Restore wallet"}
              </Button>
            </CardContent>
          </form>
        </Card>
      )}
    </div>
  );
}

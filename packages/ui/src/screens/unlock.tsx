import { useState, type FormEvent } from "react";
import { VaultError, unlockSession } from "@af-wallet/core";
import { Loader2, Lock } from "lucide-react";

import { Alert, AlertDescription } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { wipeWallet } from "../lib/wipe";
import { useWalletCtx } from "../wallet-context";

export function Unlock() {
  const { unlock, walletStore, mainStore, sessionStore } = useWalletCtx();

  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (password === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      const session = await unlockSession(password, walletStore);
      // ctx.unlock also persists the mnemonic to sessionStore when present.
      unlock(session.mnemonic);
    } catch (err) {
      setError(
        err instanceof VaultError && err.code === "bad-password"
          ? "Wrong password. Please try again."
          : `Could not unlock: ${err instanceof Error ? err.message : String(err)}`,
      );
      setBusy(false);
    }
  }

  async function resetWallet() {
    setResetting(true);
    setResetError(null);
    try {
      await wipeWallet(mainStore, sessionStore);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : String(err));
      setResetting(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-muted-foreground" />
            <CardTitle>Wallet locked</CardTitle>
          </div>
          <CardDescription>Enter your password to unlock.</CardDescription>
        </CardHeader>
        <form onSubmit={onSubmit}>
          <CardContent className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="unlock-password">Password</Label>
              <Input
                id="unlock-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                autoComplete="current-password"
              />
            </div>
            <Button type="submit" className="w-full" disabled={password === "" || busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Unlock
            </Button>
            <div className="text-center">
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs text-muted-foreground"
                onClick={() => setShowHint((v) => !v)}
              >
                Forgot password?
              </Button>
            </div>
            {showHint && (
              <>
                <p className="text-xs leading-snug text-muted-foreground">
                  Your password can't be recovered. If you still have your
                  recovery phrase, reset this wallet and choose "Restore
                  existing wallet" during onboarding to set a new password.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full text-destructive"
                  onClick={() => {
                    setConfirmText("");
                    setResetError(null);
                    setResetOpen(true);
                  }}
                >
                  Reset wallet
                </Button>
              </>
            )}
          </CardContent>
        </form>
      </Card>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset wallet?</DialogTitle>
            <DialogDescription>
              This removes the encrypted vault, accounts, settings and address
              book from this device. Without your recovery phrase, the funds in
              this wallet will be lost forever. Type{" "}
              <span className="font-mono font-semibold">RESET</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="RESET"
            className="font-mono"
            aria-label="Type RESET to confirm"
          />
          {resetError && <p className="text-xs text-destructive">{resetError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={confirmText !== "RESET" || resetting}
              onClick={() => void resetWallet()}
            >
              {resetting && <Loader2 className="animate-spin" />}
              Reset wallet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

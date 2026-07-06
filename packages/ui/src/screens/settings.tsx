import { useEffect, useState } from "react";
import {
  BackendClient,
  BackendApiError,
  VaultError,
  deleteVault,
  unlockVault,
  type Network,
} from "@af-wallet/core";
import { Loader2, TriangleAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { useWalletCtx } from "../wallet-context";

const APP_VERSION = "0.0.1";

/** Mirrors core's private persistence keys, cleared on wallet deletion. */
const MAIN_STORE_KEYS = ["afw.accounts.v1", "afw.settings.v1", "afw.addressbook.v1"];
const SESSION_STORE_KEY = "afw.session.v1";

function errorMessage(err: unknown): string {
  if (err instanceof BackendApiError) {
    try {
      const parsed = JSON.parse(err.body) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      // fall through to the generic message
    }
    return `Backend error (HTTP ${err.status})`;
  }
  if (err instanceof TypeError) {
    return "Could not reach the backend — check the URL and that it is running.";
  }
  return err instanceof Error ? err.message : String(err);
}

type TestState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; version: string }
  | { kind: "error"; message: string };

export function SettingsScreen() {
  const {
    backend,
    network,
    setNetwork,
    account,
    walletStore,
    mainStore,
    sessionStore,
    bumpRefresh,
  } = useWalletCtx();

  // --- Backend URL ---
  const [url, setUrl] = useState(backend.baseUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlSaved, setUrlSaved] = useState(false);
  const [test, setTest] = useState<TestState>({ kind: "idle" });
  useEffect(() => setUrl(backend.baseUrl), [backend.baseUrl]);

  // --- Recovery phrase reveal ---
  const [password, setPassword] = useState("");
  const [phrase, setPhrase] = useState<string | null>(null);
  const [phraseError, setPhraseError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  // --- Delete wallet ---
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function normalizedUrl(): string | null {
    const trimmed = url.trim().replace(/\/+$/, "");
    try {
      new URL(trimmed);
      return trimmed;
    } catch {
      return null;
    }
  }

  async function saveBackendUrl() {
    const next = normalizedUrl();
    if (next === null) {
      setUrlError("Enter a valid URL, e.g. http://localhost:8080");
      return;
    }
    setUrlError(null);
    const current = await walletStore.settings();
    await walletStore.saveSettings({
      backendUrl: next,
      network: current?.network ?? network,
      activeAccountIndex: current?.activeAccountIndex ?? account?.index ?? 0,
    });
    setUrl(next);
    setUrlSaved(true);
    bumpRefresh();
  }

  async function testConnection() {
    const next = normalizedUrl();
    if (next === null) {
      setTest({ kind: "error", message: "Enter a valid URL first." });
      return;
    }
    setTest({ kind: "testing" });
    try {
      const health = await new BackendClient(next).health();
      setTest({ kind: "ok", version: health.version });
    } catch (err) {
      setTest({ kind: "error", message: errorMessage(err) });
    }
  }

  async function revealPhrase() {
    setRevealing(true);
    setPhraseError(null);
    try {
      setPhrase(await unlockVault(password, mainStore));
      setPassword("");
    } catch (err) {
      setPhraseError(
        err instanceof VaultError && err.code === "bad-password"
          ? "Wrong password."
          : errorMessage(err),
      );
    } finally {
      setRevealing(false);
    }
  }

  async function deleteWallet() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteVault(mainStore);
      await Promise.all(MAIN_STORE_KEYS.map((key) => mainStore.remove(key)));
      await sessionStore?.remove(SESSION_STORE_KEY);
      window.location.reload();
    } catch (err) {
      setDeleteError(errorMessage(err));
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Backend</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="settings-backend-url">walletd URL</Label>
            <Input
              id="settings-backend-url"
              className="font-mono"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setUrlSaved(false);
                setTest({ kind: "idle" });
              }}
              placeholder="http://localhost:8080"
            />
          </div>
          {urlError && <p className="text-xs text-destructive">{urlError}</p>}
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => void saveBackendUrl()}>
              {urlSaved ? "Saved" : "Save"}
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              disabled={test.kind === "testing"}
              onClick={() => void testConnection()}
            >
              {test.kind === "testing" && <Loader2 className="animate-spin" />}
              Test connection
            </Button>
          </div>
          {test.kind === "ok" && (
            <p className="text-xs text-muted-foreground">
              Connected — walletd v{test.version}
            </p>
          )}
          {test.kind === "error" && (
            <p className="text-xs text-destructive">{test.message}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Network</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Select value={network} onValueChange={(v) => setNetwork(v as Network)}>
            <SelectTrigger aria-label="Network">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="mainnet">Mainnet</SelectItem>
              <SelectItem value="testnet">Testnet</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Applies to all chains. Also switchable from the header.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recovery phrase</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {phrase === null ? (
            <>
              <p className="text-xs text-muted-foreground">
                Re-enter your password to reveal the recovery phrase.
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="settings-reveal-password">Password</Label>
                <Input
                  id="settings-reveal-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
              {phraseError && <p className="text-xs text-destructive">{phraseError}</p>}
              <Button
                variant="outline"
                className="w-full"
                disabled={revealing || password === ""}
                onClick={() => void revealPhrase()}
              >
                {revealing && <Loader2 className="animate-spin" />}
                Reveal recovery phrase
              </Button>
            </>
          ) : (
            <>
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Never share these words</AlertTitle>
                <AlertDescription>
                  Anyone with your recovery phrase can steal all your funds on
                  every chain.
                </AlertDescription>
              </Alert>
              <ol className="grid grid-cols-3 gap-x-2 gap-y-1 rounded-md border p-3 blur-sm transition-all duration-200 hover:blur-none">
                {phrase.split(/\s+/).map((word, i) => (
                  <li key={i} className="text-sm">
                    <span className="mr-1 text-xs text-muted-foreground">{i + 1}.</span>
                    {word}
                  </li>
                ))}
              </ol>
              <p className="text-center text-xs text-muted-foreground">
                Hover over the words to reveal them.
              </p>
              <Button variant="outline" className="w-full" onClick={() => setPhrase(null)}>
                Hide
              </Button>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="border-destructive/50">
        <CardHeader>
          <CardTitle className="text-destructive">Danger zone</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Removes the encrypted vault, accounts, settings and address book
            from this device. Your funds stay on chain — you can restore access
            anywhere with the recovery phrase.
          </p>
          <Button
            variant="destructive"
            className="w-full"
            onClick={() => {
              setConfirmText("");
              setDeleteError(null);
              setDeleteOpen(true);
            }}
          >
            Delete wallet from this device
          </Button>
        </CardContent>
      </Card>

      <p className="text-center text-xs text-muted-foreground">
        AF Wallet v{APP_VERSION}
      </p>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete wallet?</DialogTitle>
            <DialogDescription>
              This cannot be undone. Without your recovery phrase, the funds in
              this wallet will be lost forever. Type{" "}
              <span className="font-mono font-semibold">DELETE</span> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DELETE"
            className="font-mono"
            aria-label="Type DELETE to confirm"
          />
          {deleteError && <p className="text-xs text-destructive">{deleteError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={confirmText !== "DELETE" || deleting}
              onClick={() => void deleteWallet()}
            >
              {deleting && <Loader2 className="animate-spin" />}
              Delete wallet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

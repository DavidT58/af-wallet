import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackendClient,
  WalletStore,
  decodeStoredSession,
  deriveAccountMeta,
  encodeStoredSession,
  vaultExists,
  type Account,
  type Network,
  type StorageAdapter,
} from "@af-wallet/core";
import { Check, ChevronDown, Lock, Plus } from "lucide-react";

import { AppShell } from "./AppShell";
import { Button } from "./components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { Skeleton } from "./components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { Book } from "./screens/book";
import { Bridge } from "./screens/bridge";
import { Dashboard } from "./screens/dashboard";
import { History } from "./screens/history";
import { Onboarding } from "./screens/onboarding";
import { Receive } from "./screens/receive";
import { Send } from "./screens/send";
import { SettingsScreen } from "./screens/settings";
import { Unlock } from "./screens/unlock";
import { WalletContext, type WalletCtxValue } from "./wallet-context";

/**
 * Stored-session record (mnemonic + expiry, see encodeStoredSession)
 * parked in the ephemeral session store while unlocked.
 */
const SESSION_KEY = "afw.session.v1";
const AUTO_LOCK_MS = 15 * 60_000;
const ACTIVITY_CHECK_MS = 30_000;

type Phase = "booting" | "onboarding" | "locked" | "unlocked";

const TABS = [
  { id: "dashboard", label: "Home" },
  { id: "send", label: "Send" },
  { id: "receive", label: "Receive" },
  { id: "history", label: "History" },
  { id: "bridge", label: "Bridge" },
  { id: "book", label: "Book" },
  { id: "settings", label: "Settings" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export interface WalletAppProps {
  /** Persistent adapter for the vault, accounts, settings, address book. */
  store: StorageAdapter;
  /**
   * Ephemeral adapter that outlives a popup close but not the browser
   * session (chrome.storage.session); null on the web where the page
   * lives as long as the session should.
   */
  sessionStore: StorageAdapter | null;
  /** Used until the user saves a backend URL in settings. */
  defaultBackendUrl: string;
}

export function WalletApp({ store, sessionStore, defaultBackendUrl }: WalletAppProps) {
  const walletStore = useMemo(() => new WalletStore(store), [store]);

  const [phase, setPhase] = useState<Phase>("booting");
  const [backendUrl, setBackendUrl] = useState(defaultBackendUrl);
  const [network, setNetworkState] = useState<Network>("mainnet");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [session, setSession] = useState<{ mnemonic: string } | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [tab, setTab] = useState<TabId>("dashboard");

  /**
   * Loads persisted accounts, deriving account 0 on first unlock and
   * re-deriving any account persisted before the Prime-testnet address
   * split (missing cardanoTestnetAddress); names are preserved.
   */
  const loadAccounts = useCallback(
    async (mnemonic: string) => {
      let known = await walletStore.accounts();
      if (known.length === 0) {
        known = [await deriveAccountMeta(mnemonic, 0)];
        await walletStore.saveAccounts(known);
      } else if (known.some((a) => !a.cardanoTestnetAddress)) {
        known = await Promise.all(
          known.map((a) =>
            a.cardanoTestnetAddress ? a : deriveAccountMeta(mnemonic, a.index, a.name),
          ),
        );
        await walletStore.saveAccounts(known);
      }
      setAccounts(known);
    },
    [walletStore],
  );

  // Boot: restore settings/accounts, then decide which surface to show.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [exists, settings, known] = await Promise.all([
        vaultExists(store),
        walletStore.settings(),
        walletStore.accounts(),
      ]);
      if (cancelled) return;
      if (settings) {
        setBackendUrl(settings.backendUrl);
        setNetworkState(settings.network);
        setActiveIndex(settings.activeAccountIndex);
      }
      setAccounts(known);
      if (!exists) {
        setPhase("onboarding");
        return;
      }
      if (sessionStore) {
        const saved = await sessionStore.get(SESSION_KEY);
        if (cancelled) return;
        const mnemonic = decodeStoredSession(saved);
        if (mnemonic !== null) {
          // Opening the popup counts as activity: restart the window.
          void sessionStore.set(
            SESSION_KEY,
            encodeStoredSession(mnemonic, Date.now() + AUTO_LOCK_MS),
          );
          setSession({ mnemonic });
          setPhase("unlocked");
          void loadAccounts(mnemonic);
          return;
        }
        if (saved !== null) void sessionStore.remove(SESSION_KEY);
      }
      setPhase("locked");
    })();
    return () => {
      cancelled = true;
    };
  }, [store, sessionStore, walletStore, loadAccounts]);

  const persistSettings = useCallback(
    (next: { backendUrl?: string; network?: Network; activeAccountIndex?: number }) => {
      void walletStore.saveSettings({
        backendUrl: next.backendUrl ?? backendUrl,
        network: next.network ?? network,
        activeAccountIndex: next.activeAccountIndex ?? activeIndex,
      });
    },
    [walletStore, backendUrl, network, activeIndex],
  );

  const setNetwork = useCallback(
    (next: Network) => {
      setNetworkState(next);
      persistSettings({ network: next });
    },
    [persistSettings],
  );

  const setActiveAccount = useCallback(
    (index: number) => {
      setActiveIndex(index);
      persistSettings({ activeAccountIndex: index });
    },
    [persistSettings],
  );

  const unlock = useCallback(
    (mnemonic: string) => {
      setSession({ mnemonic });
      setPhase("unlocked");
      setTab("dashboard");
      void sessionStore?.set(
        SESSION_KEY,
        encodeStoredSession(mnemonic, Date.now() + AUTO_LOCK_MS),
      );
      void loadAccounts(mnemonic);
    },
    [sessionStore, loadAccounts],
  );

  const lock = useCallback(() => {
    setSession(null);
    setPhase("locked");
    void sessionStore?.remove(SESSION_KEY);
  }, [sessionStore]);

  const addAccount = useCallback(async () => {
    if (!session) return;
    const nextIndex = accounts.reduce((max, a) => Math.max(max, a.index), -1) + 1;
    const created = await deriveAccountMeta(session.mnemonic, nextIndex);
    const next = [...accounts, created];
    setAccounts(next);
    await walletStore.saveAccounts(next);
    setActiveAccount(nextIndex);
  }, [session, accounts, walletStore, setActiveAccount]);

  const bumpRefresh = useCallback(() => setRefreshNonce((n) => n + 1), []);

  // Settings saved by a screen (backend URL, network) take effect on bump.
  useEffect(() => {
    if (refreshNonce === 0) return;
    void walletStore.settings().then((s) => {
      if (!s) return;
      setBackendUrl(s.backendUrl);
      setNetworkState(s.network);
    });
  }, [refreshNonce, walletStore]);

  // 15-minute inactivity auto-lock while unlocked.
  const lastActivity = useRef(Date.now());
  useEffect(() => {
    if (phase !== "unlocked") return;
    lastActivity.current = Date.now();
    const touch = () => {
      lastActivity.current = Date.now();
    };
    const events = ["pointerdown", "keydown"] as const;
    for (const name of events) window.addEventListener(name, touch, { passive: true });
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current >= AUTO_LOCK_MS) {
        lock();
      } else if (session) {
        // Push the activity-based expiry into the parked record so the
        // timeout also holds across popup closes (the session store
        // outlives this document by days).
        void sessionStore?.set(
          SESSION_KEY,
          encodeStoredSession(session.mnemonic, lastActivity.current + AUTO_LOCK_MS),
        );
      }
    }, ACTIVITY_CHECK_MS);
    return () => {
      for (const name of events) window.removeEventListener(name, touch);
      window.clearInterval(timer);
    };
  }, [phase, lock, session, sessionStore]);

  const backend = useMemo(() => new BackendClient(backendUrl), [backendUrl]);
  const account =
    accounts.find((a) => a.index === activeIndex) ?? accounts[0] ?? null;

  const ctx: WalletCtxValue = {
    backend,
    network,
    setNetwork,
    session,
    unlock,
    account,
    accounts,
    setActiveAccount,
    addAccount,
    walletStore,
    mainStore: store,
    sessionStore,
    lock,
    refreshNonce,
    bumpRefresh,
  };

  return (
    <WalletContext.Provider value={ctx}>
      <AppShell>
        {phase === "booting" && (
          <div className="flex flex-1 flex-col gap-3 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        )}
        {phase === "onboarding" && <Onboarding />}
        {phase === "locked" && <Unlock />}
        {phase === "unlocked" && (
          <>
            <header className="flex items-center gap-2 border-b px-3 py-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="max-w-44 gap-1.5 px-2 font-medium"
                  >
                    <span className="truncate">{account?.name ?? "…"}</span>
                    <ChevronDown className="!size-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {accounts.map((a) => (
                    <DropdownMenuItem
                      key={a.index}
                      onSelect={() => setActiveAccount(a.index)}
                    >
                      <span className="truncate">{a.name}</span>
                      {a.index === account?.index && <Check className="ml-auto" />}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void addAccount()}>
                    <Plus />
                    Add account
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <div className="ml-auto flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs capitalize"
                  onClick={() =>
                    setNetwork(network === "mainnet" ? "testnet" : "mainnet")
                  }
                >
                  {network}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Lock wallet"
                  onClick={lock}
                >
                  <Lock />
                </Button>
              </div>
            </header>
            <Tabs
              value={tab}
              onValueChange={(v) => setTab(v as TabId)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="overflow-x-auto border-b">
                <TabsList className="h-9 w-max min-w-full justify-start rounded-none bg-transparent px-1">
                  {TABS.map((t) => (
                    <TabsTrigger
                      key={t.id}
                      value={t.id}
                      className="px-2.5 text-xs data-[state=active]:shadow-none"
                    >
                      {t.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              <main className="flex-1 overflow-y-auto p-4">
                {tab === "dashboard" && <Dashboard />}
                {tab === "send" && <Send />}
                {tab === "receive" && <Receive />}
                {tab === "history" && <History />}
                {tab === "bridge" && <Bridge />}
                {tab === "book" && <Book />}
                {tab === "settings" && <SettingsScreen />}
              </main>
            </Tabs>
          </>
        )}
      </AppShell>
    </WalletContext.Provider>
  );
}

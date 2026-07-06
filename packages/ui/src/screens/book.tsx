import { useEffect, useState } from "react";
import type { AddressBookEntry, ChainId } from "@af-wallet/core";
import { Check, Copy, Trash2 } from "lucide-react";

import { ChainBadge } from "../ChainBadge";
import { Badge } from "../components/ui/badge";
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
import { Skeleton } from "../components/ui/skeleton";
import { useWalletCtx } from "../wallet-context";

type Kind = AddressBookEntry["chainKind"];

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

function isValidAddress(kind: Kind, address: string): boolean {
  return kind === "cardano"
    ? (address.startsWith("addr1") || address.startsWith("addr_test1")) &&
        address.length > 20
    : EVM_ADDRESS_RE.test(address);
}

/**
 * Where the entry works: evm-kind on Nexus+Base; a cardano-kind addr1… on
 * Prime (mainnet) + Vector; an addr_test1… on Prime testnet only.
 */
function EntryBadges({ entry }: { entry: AddressBookEntry }) {
  if (entry.chainKind === "cardano" && entry.address.startsWith("addr_test1")) {
    return (
      <span className="flex items-center gap-1">
        <ChainBadge chain="prime" />
        <Badge variant="outline">testnet</Badge>
      </span>
    );
  }
  const chains: ChainId[] =
    entry.chainKind === "cardano" ? ["prime", "vector"] : ["nexus", "base"];
  return (
    <span className="flex gap-1">
      {chains.map((c) => (
        <ChainBadge key={c} chain={c} />
      ))}
    </span>
  );
}

export function Book() {
  const { walletStore, refreshNonce, bumpRefresh } = useWalletCtx();

  const [entries, setEntries] = useState<AddressBookEntry[] | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AddressBookEntry | null>(null);

  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<Kind>("cardano");
  const [address, setAddress] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void walletStore.listAddresses().then((list) => {
      if (!cancelled) setEntries(list);
    });
    return () => {
      cancelled = true;
    };
  }, [walletStore, refreshNonce]);

  function copyAddress(entry: AddressBookEntry) {
    void navigator.clipboard.writeText(entry.address).then(() => {
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId((id) => (id === entry.id ? null : id)), 1500);
    });
  }

  async function addEntry() {
    const trimmedLabel = label.trim();
    const trimmedAddress = address.trim();
    if (trimmedLabel === "") {
      setFormError("Enter a label.");
      return;
    }
    if (!isValidAddress(kind, trimmedAddress)) {
      setFormError(
        kind === "cardano"
          ? "Cardano-style addresses start with addr1… (or addr_test1… for Prime testnet)."
          : "EVM addresses are 0x followed by 40 hex characters.",
      );
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await walletStore.addAddress({ label: trimmedLabel, chainKind: kind, address: trimmedAddress });
      setLabel("");
      setAddress("");
      bumpRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    await walletStore.removeAddress(pendingDelete.id);
    setPendingDelete(null);
    bumpRefresh();
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Address book</CardTitle>
        </CardHeader>
        <CardContent>
          {entries === null ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved addresses yet.</p>
          ) : (
            <ul className="space-y-3">
              {entries.map((entry) => (
                <li key={entry.id} className="space-y-1.5 rounded-md border p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{entry.label}</span>
                    <EntryBadges entry={entry} />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                      {entry.address}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      aria-label={`Copy address for ${entry.label}`}
                      onClick={() => copyAddress(entry)}
                    >
                      {copiedId === entry.id ? <Check /> : <Copy />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 text-destructive hover:text-destructive"
                      aria-label={`Delete ${entry.label}`}
                      onClick={() => setPendingDelete(entry)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add address</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="book-label">Label</Label>
            <Input
              id="book-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Exchange deposit"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="book-kind">Address type</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
              <SelectTrigger id="book-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cardano">Cardano-style (Prime / Vector)</SelectItem>
                <SelectItem value="evm">EVM (Nexus / Base)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="book-address">Address</Label>
            <Input
              id="book-address"
              className="font-mono"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={kind === "cardano" ? "addr1… or addr_test1…" : "0x…"}
            />
          </div>
          {formError && <p className="text-xs text-destructive">{formError}</p>}
          <Button className="w-full" disabled={saving} onClick={() => void addEntry()}>
            Add to book
          </Button>
        </CardContent>
      </Card>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete address?</DialogTitle>
            <DialogDescription className="break-all">
              “{pendingDelete?.label}” ({pendingDelete?.address}) will be removed
              from your address book.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

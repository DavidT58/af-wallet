import type { Network } from "../chains/types";
import type { StorageAdapter } from "../vault/storage";

/**
 * Namespaced JSON persistence for everything except the vault itself:
 * derived account metadata, app settings and the address book.
 */

export interface Account {
  index: number;
  name: string;
  /** Mainnet-flag address (addr1): Vector both networks + Prime mainnet. */
  cardanoAddress: string;
  rewardAddress: string | null;
  /**
   * Testnet-flag address (addr_test1): Prime testnet only. Same keys as
   * cardanoAddress. Accounts persisted before this field existed are
   * backfilled by ensureAccount on unlock.
   */
  cardanoTestnetAddress: string;
  testnetRewardAddress: string | null;
  /** Shared by all EVM chains. */
  evmAddress: `0x${string}`;
}

export interface Settings {
  backendUrl: string;
  network: Network;
  activeAccountIndex: number;
}

export interface AddressBookEntry {
  id: string;
  label: string;
  chainKind: "cardano" | "evm";
  address: string;
}

const ACCOUNTS_KEY = "afw.accounts.v1";
const SETTINGS_KEY = "afw.settings.v1";
const ADDRESS_BOOK_KEY = "afw.addressbook.v1";

export class WalletStore {
  /** The underlying adapter, shared with the vault (same physical store). */
  constructor(readonly kv: StorageAdapter) {}

  accounts(): Promise<Account[]> {
    return this.read<Account[]>(ACCOUNTS_KEY, []);
  }

  async saveAccounts(accounts: Account[]): Promise<void> {
    await this.kv.set(ACCOUNTS_KEY, JSON.stringify(accounts));
  }

  settings(): Promise<Settings | null> {
    return this.read<Settings | null>(SETTINGS_KEY, null);
  }

  async saveSettings(settings: Settings): Promise<void> {
    await this.kv.set(SETTINGS_KEY, JSON.stringify(settings));
  }

  listAddresses(): Promise<AddressBookEntry[]> {
    return this.read<AddressBookEntry[]>(ADDRESS_BOOK_KEY, []);
  }

  async addAddress(
    entry: Omit<AddressBookEntry, "id">,
  ): Promise<AddressBookEntry> {
    const created: AddressBookEntry = { id: crypto.randomUUID(), ...entry };
    const list = await this.listAddresses();
    await this.kv.set(ADDRESS_BOOK_KEY, JSON.stringify([...list, created]));
    return created;
  }

  /** Remove everything this store persists (wallet deletion / reset). */
  async wipe(): Promise<void> {
    await Promise.all(
      [ACCOUNTS_KEY, SETTINGS_KEY, ADDRESS_BOOK_KEY].map((key) =>
        this.kv.remove(key),
      ),
    );
  }

  async removeAddress(id: string): Promise<void> {
    const list = await this.listAddresses();
    await this.kv.set(
      ADDRESS_BOOK_KEY,
      JSON.stringify(list.filter((e) => e.id !== id)),
    );
  }

  private async read<T>(key: string, fallback: T): Promise<T> {
    const raw = await this.kv.get(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  }
}

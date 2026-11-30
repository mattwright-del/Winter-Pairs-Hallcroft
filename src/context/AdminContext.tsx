import { createContext, useContext, useState, type ReactNode } from 'react';

const ADMIN_PIN = '9013';
const STORAGE_KEY = 'hallcroft_winter_pairs_admin';

interface AdminContextValue {
  isAdmin: boolean;
  unlockAdmin: (pin: string) => boolean;
  lockAdmin: () => void;
}

const AdminContext = createContext<AdminContextValue | undefined>(undefined);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  function unlockAdmin(pin: string): boolean {
    if (pin.trim() === ADMIN_PIN) {
      setIsAdmin(true);
      try {
        sessionStorage.setItem(STORAGE_KEY, 'true');
      } catch {
        // Ignore storage errors in private browsing
      }
      return true;
    }
    return false;
  }

  function lockAdmin(): void {
    setIsAdmin(false);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <AdminContext.Provider value={{ isAdmin, unlockAdmin, lockAdmin }}>
      {children}
    </AdminContext.Provider>
  );
}

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error('useAdmin must be used inside an AdminProvider');
  }
  return ctx;
}

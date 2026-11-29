import { createContext, useContext } from 'react';
import type { User } from './api/types';

export interface AuthValue {
  user: User | null;
  setUser: (u: User | null) => void;
}

export const AuthContext = createContext<AuthValue>({ user: null, setUser: () => {} });

export function useAuth(): AuthValue {
  return useContext(AuthContext);
}

export function canEdit(user: User | null): boolean {
  return user?.role === 'owner' || user?.role === 'editor';
}

'use client';

import { createContext, useContext } from 'react';

export const VendorNotifications = createContext(null);

export function useVendorNotifications() {
  return useContext(VendorNotifications);
}

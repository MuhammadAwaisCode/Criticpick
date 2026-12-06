'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { fetchVendorContext, updateVendorContextSettings } from '@/actions/vendorActions';

const VendorContext = createContext(undefined);

export function VendorProvider({ children }) {
  const [vendorData, setVendorData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const generation = useRef(0);
  const saving = useRef(false);

  const loadVendor = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchVendorContext();
      if (request !== generation.current) return;
      if (!result?.vendor || result.error) throw new Error(result?.error || 'Could not load vendor details.');
      setVendorData(result.vendor);
    } catch (err) {
      if (request !== generation.current) return;
      setVendorData(null);
      setError(err instanceof Error ? err : new Error('Could not load vendor details.'));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVendor();
    return () => { generation.current += 1; };
  }, [loadVendor]);

  const updateStoreSettings = async (updates) => {
    if (saving.current || loading) return { error: new Error('Please wait for the current request to finish.') };
    if (!vendorData?.id) return { error: new Error('No verified vendor record found.') };
    saving.current = true;
    const request = ++generation.current;
    try {
      const result = await updateVendorContextSettings(updates);
      if (!result?.vendor || result.error) return { error: new Error(result?.error || 'Could not save store settings.') };
      if (request === generation.current) setVendorData(result.vendor);
      return { error: null };
    } catch {
      return { error: new Error('Could not save store settings.') };
    } finally {
      saving.current = false;
    }
  };

  // Storage policies and avatar persistence columns must be verified first.
  const uploadAvatar = async () => ({ error: new Error('Logo upload is unavailable until secure vendor asset storage is configured.') });
  // Never generate a public URL or upload an identity document to an unverified bucket.
  const uploadIdentityDocument = async () => ({ error: new Error('Identity document upload is unavailable until private verification storage is configured.') });

  return <VendorContext.Provider value={{ vendorData, loading, isLoadingVendor: loading, error, refreshVendor: loadVendor,
    updateStoreSettings, uploadAvatar, uploadIdentityDocument }}>{children}</VendorContext.Provider>;
}

export function useVendor() {
  const ctx = useContext(VendorContext);
  if (ctx === undefined) throw new Error('useVendor must be used within a VendorProvider');
  return ctx;
}

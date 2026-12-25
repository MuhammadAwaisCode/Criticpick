'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { fetchVendorContext } from '@/actions/vendorActions';

const VendorContext = createContext(undefined);

export function VendorProvider({ children }) {
  const [vendorData, setVendorData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const generation = useRef(0);

  const resolveVendor = useCallback((request, result) => {
    if (request !== generation.current) return;

    if (!result?.vendor || result.error) {
      setVendorData(null);
      setError(
        new Error(result?.error || 'Could not load vendor details.')
      );
    } else {
      setVendorData(result.vendor);
      setError(null);
    }

    setLoading(false);
  }, []);

  const rejectVendor = useCallback((request, err) => {
    if (request !== generation.current) return;

    setVendorData(null);
    setError(
      err instanceof Error
        ? err
        : new Error('Could not load vendor details.')
    );
    setLoading(false);
  }, []);

  const loadVendor = useCallback(async () => {
    const request = ++generation.current;

    setLoading(true);
    setError(null);

    try {
      const result = await fetchVendorContext();
      resolveVendor(request, result);
    } catch (err) {
      rejectVendor(request, err);
    }
  }, [resolveVendor, rejectVendor]);

  useEffect(() => {
    const request = ++generation.current;

    fetchVendorContext()
      .then(result => resolveVendor(request, result))
      .catch(err => rejectVendor(request, err));

    return () => {
      generation.current += 1;
    };
  }, [resolveVendor, rejectVendor]);

  // Never generate a public URL or upload an identity document to an unverified bucket.
  const uploadIdentityDocument = async () => ({ error: new Error('Identity document upload is unavailable until private verification storage is configured.') });

  return <VendorContext.Provider value={{ vendorData, loading, isLoadingVendor: loading, error, refreshVendor: loadVendor,
    uploadIdentityDocument }}>{children}</VendorContext.Provider>;
}

export function useVendor() {
  const ctx = useContext(VendorContext);
  if (ctx === undefined) throw new Error('useVendor must be used within a VendorProvider');
  return ctx;
}

'use client';
import {useEffect,useState} from 'react';
import {readAccountSection,saveAccountSection} from '@/actions/vendorAccountSettings';

export function useVendorSection(section, owner) {
  const [scope, setScope] = useState({ owner, section });
  const [record, setRecord] = useState(null);

  if (scope.owner !== owner || scope.section !== section) {
    setScope({ owner, section });
    setRecord(null);
  }

  useEffect(() => {
    if (!scope.owner) return;

    let active = true;

    readAccountSection(scope.section)
      .then(result => {
        if (!active) return;

        setRecord({
          scope,
          value: { ...result, owner: scope.owner }
        });
      })
      .catch(() => {
        if (!active) return;

        setRecord({
          scope,
          value: {
            owner: scope.owner,
            success: false,
            error: 'Could not load settings.'
          }
        });
      });

    return () => {
      active = false;
    };
  }, [scope]);

  const current =
    owner &&
    scope.owner === owner &&
    scope.section === section &&
    record?.scope === scope
      ? record.value
      : null;

  async function save(fields) {
    if (!current?.success) {
      return {
        success: false,
        error: 'Reload settings before saving.'
      };
    }

    const result = await saveAccountSection(
      section,
      current.revision,
      fields
    );

    if (result.success) {
      setRecord(previous => {
        if (
          previous !== record ||
          previous?.scope !== scope
        ) {
          return previous;
        }

        return {
          scope,
          value: { ...result, owner }
        };
      });
    }

    return result;
  }

  return {record:current,save};
}
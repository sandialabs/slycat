/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import { useEffect, useRef, useState } from "react";
import client from "js/slycat-web-client";

/**
 * Looks up the full name of each user id, once per id, and returns the names found so far.
 * Ids that can't be looked up are left out, so callers fall back to showing the id.
 */
export default function useUserNames(uids: string[]): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const requestedRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const key = uids.join("\n");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    uids.forEach((uid) => {
      if (requestedRef.current.has(uid)) {
        return;
      }
      requestedRef.current.add(uid);
      client.get_user({
        uid,
        success: (user: { name?: string }) => {
          if (mountedRef.current && user.name) {
            setNames((prev) => ({ ...prev, [uid]: user.name as string }));
          }
        },
        error: () => {},
      });
    });
    // `key` stands in for `uids`, which is a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return names;
}

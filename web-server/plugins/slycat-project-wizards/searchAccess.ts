/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import client from "js/slycat-web-client";
import api_root from "js/slycat-api-root";

export type UserSearchResult = {
  uid: string;
  name: string;
};

export type MetagroupSearchResult = {
  name: string;
  owner: string;
  memberCount: number;
};

/**
 * Finds users matching the query.
 *
 * There is no user search endpoint yet, so for now this finds a user only by their exact
 * username. When the search endpoint is available, only this function needs to change.
 */
export function searchUsers(query: string): Promise<UserSearchResult[]> {
  const uid = query.trim();
  if (!uid) {
    return Promise.resolve([]);
  }
  return new Promise((resolve) => {
    client.get_user({
      uid: encodeURIComponent(uid),
      success: (user: { uid: string; name?: string }) =>
        resolve([{ uid: user.uid, name: user.name || user.uid }]),
      error: () => resolve([]),
    });
  });
}

/**
 * Metagroup search matches names that contain the text anywhere, so one or two characters
 * match nearly every group in a large directory. Shorter searches aren't sent.
 */
export const METAGROUP_SEARCH_MIN_LENGTH = 3;

/**
 * Orders metagroups so the closest matches come first: an exact name, then names that start
 * with the query, then the rest. Each group is sorted by name. Case is ignored.
 */
export function sortMetagroupsByMatch(
  groups: MetagroupSearchResult[],
  query: string,
): MetagroupSearchResult[] {
  const search = query.trim().toLowerCase();
  const rank = (group: MetagroupSearchResult) => {
    const name = group.name.toLowerCase();
    if (name === search) {
      return 0;
    }
    return name.startsWith(search) ? 1 : 2;
  };
  return [...groups].sort(
    (left, right) =>
      rank(left) - rank(right) ||
      left.name.localeCompare(right.name, undefined, { sensitivity: "base" }),
  );
}

/**
 * Finds metagroups whose names match the query. Pass a signal to cancel the request when a
 * newer search replaces it. A cancelled or failed search finds nothing.
 */
export function searchMetagroups(
  query: string,
  signal?: AbortSignal,
): Promise<MetagroupSearchResult[]> {
  const search = query.trim();
  if (search.length < METAGROUP_SEARCH_MIN_LENGTH) {
    return Promise.resolve([]);
  }
  return fetch(api_root + "groups/" + encodeURIComponent(search), {
    credentials: "same-origin",
    signal,
  })
    .then((response) => {
      if (!response.ok) {
        throw new Error("Metagroup search failed with status " + response.status);
      }
      return response.json();
    })
    .then((groups: Array<{ name: string; owner: string; member_count: number }>) =>
      groups.map((group) => ({
        name: group.name,
        owner: group.owner,
        memberCount: group.member_count,
      })),
    )
    .catch(() => []);
}

/* Copyright (c) 2013, 2018 National Technology and Engineering Solutions of Sandia, LLC . Under the terms of Contract
 DE-NA0003525 with National Technology and Engineering Solutions of Sandia, LLC, the U.S. Government
 retains certain rights in this software. */

import React, { useEffect, useRef, useState } from "react";
import Icon from "components/Icons/Icon";
import "./edit-ui.css";
import { ACL_METAGROUPS_LABEL, ACL_USERS_LABEL, type AclRowKind } from "./ProjectAclTable";
import {
  METAGROUP_NEED_TO_KNOW,
  metagroupPermissionDescription,
  permissionDescription,
  USER_NEED_TO_KNOW,
  type AclRole,
} from "./projectAcl";
import {
  METAGROUP_SEARCH_MIN_LENGTH,
  searchMetagroups,
  searchUsers,
  sortMetagroupsByMatch,
} from "./searchAccess";

const SEARCH_DEBOUNCE_MS = 500;

// A short search can match thousands of metagroups. The list draws this many at first and
// this many more each time the person scrolls or arrows to its end, so the page doesn't
// freeze drawing them all at once.
const METAGROUP_PAGE_SIZE = 20;

const ROLE_LABEL: Record<AclRole, string> = {
  administrator: "Administrator",
  writer: "Writer",
  reader: "Reader",
};

const ALREADY_AS: Record<AclRole, string> = {
  administrator: "Already an Administrator",
  writer: "Already a Writer",
  reader: "Already a Reader",
};

/** A user or metagroup found by the search. */
export type AccessSearchResult = {
  kind: AclRowKind;
  /** The user's id, or the metagroup's name. */
  name: string;
  /** For a user, their full name. */
  fullName?: string;
  /** For a metagroup, its owner and size. */
  owner?: string;
  memberCount?: number;
};

type AccessSearchProps = {
  /** The role a user or metagroup already has in the project, if any. */
  existingRole: (kind: AclRowKind, name: string) => AclRole | undefined;
  disabled?: boolean;
  /**
   * Called when the person confirms adding the picked result. Call `done` once it is added,
   * to clear the pick and get ready for the next one.
   */
  onAdd: (result: AccessSearchResult, role: AclRole, done: () => void) => void;
};

const resultKey = (result: AccessSearchResult) => result.kind + ":" + result.name;

const resultTitle = (result: AccessSearchResult) => result.fullName || result.name;

const resultDetail = (result: AccessSearchResult) => {
  if (result.kind === "user") {
    return result.fullName && result.fullName !== result.name ? result.name : "";
  }
  return [
    result.owner ? "owner " + result.owner : "",
    result.memberCount === undefined
      ? ""
      : result.memberCount + (result.memberCount === 1 ? " member" : " members"),
  ]
    .filter(Boolean)
    .join(", ");
};

const ResultLabel: React.FC<{ result: AccessSearchResult }> = ({ result }) => {
  const detail = resultDetail(result);
  return (
    <span className="d-inline-flex align-items-center gap-2 mw-100">
      <Icon
        type={result.kind === "user" ? "user" : "users-three"}
        title={result.kind === "user" ? "User" : "Metagroup"}
        className="edit-project-acl-icon"
      />
      <span className="text-truncate">
        <span className="fw-semibold">{resultTitle(result)}</span>
        {detail ? <span className="text-body-secondary ms-2">{detail}</span> : null}
      </span>
    </span>
  );
};

/**
 * One search field for users and metagroups. Matches appear in a list under the field.
 * Picking one shows a panel below the field where the person chooses a role and confirms the
 * add. That panel is the add's confirmation: its Add button saves the change.
 */
const AccessSearch: React.FC<AccessSearchProps> = ({ existingRole, disabled = false, onAdd }) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AccessSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<AccessSearchResult | null>(null);
  const [role, setRole] = useState<AclRole>("reader");
  const [shownGroupCount, setShownGroupCount] = useState(METAGROUP_PAGE_SIZE);
  const searchIdRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLSelectElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const moreRef = useRef<HTMLLIElement>(null);

  const isAddable = (result: AccessSearchResult) => !existingRole(result.kind, result.name);
  const userResults = results.filter((result) => result.kind === "user");
  const groupResults = results.filter((result) => result.kind === "group");
  const shownGroups = groupResults.slice(0, shownGroupCount);
  const hiddenGroupCount = groupResults.length - shownGroups.length;
  // Only the rows on screen take part in arrow-key moves.
  const addable = [...userResults, ...shownGroups].filter(isAddable);
  const trimmed = query.trim();

  useEffect(() => {
    const search = query.trim();
    const searchId = ++searchIdRef.current;
    setResults([]);
    setActiveKey(null);
    setShownGroupCount(METAGROUP_PAGE_SIZE);
    if (!search) {
      setLoading(false);
      return;
    }
    setLoading(true);
    // Cancels this search's metagroup request once a newer search replaces it, so a stale
    // response isn't downloaded and parsed.
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      Promise.all([searchUsers(search), searchMetagroups(search, controller.signal)]).then(
        ([users, groups]) => {
          if (searchId !== searchIdRef.current) {
            return;
          }
          const found: AccessSearchResult[] = [
            ...users.map((user) => ({
              kind: "user" as const,
              name: user.uid,
              fullName: user.name,
            })),
            ...sortMetagroupsByMatch(groups, search).map((group) => ({
              kind: "group" as const,
              name: group.name,
              owner: group.owner,
              memberCount: group.memberCount,
            })),
          ];
          setResults(found);
          const first = found.find((result) => !existingRole(result.kind, result.name));
          setActiveKey(first ? resultKey(first) : null);
          setLoading(false);
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // existingRole is read only when results arrive, so it doesn't restart the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Draw the next page of metagroups once the end of the list scrolls into view.
  useEffect(() => {
    const more = moreRef.current;
    if (!more || hiddenGroupCount === 0) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShownGroupCount((count) => count + METAGROUP_PAGE_SIZE);
        }
      },
      { root: listRef.current },
    );
    observer.observe(more);
    return () => observer.disconnect();
  }, [hiddenGroupCount, shownGroupCount]);

  // Keep the highlighted result in view as the arrow keys move it.
  useEffect(() => {
    if (!activeKey) {
      return;
    }
    listRef.current
      ?.querySelector(`[data-result-key="${CSS.escape(activeKey)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  // Once a result is picked, move to its role so the keyboard flow continues there.
  useEffect(() => {
    if (picked) {
      roleRef.current?.focus();
    }
  }, [picked]);

  const pick = (result: AccessSearchResult) => {
    if (!isAddable(result)) {
      return;
    }
    setPicked(result);
    setRole("reader");
    setQuery("");
  };

  const cancelPick = () => {
    setPicked(null);
    inputRef.current?.focus();
  };

  // After an add, clear the pick and put the cursor back in the search, ready for the next one.
  const done = () => {
    setPicked(null);
    inputRef.current?.focus();
  };

  const moveActive = (step: number) => {
    if (addable.length === 0) {
      return;
    }
    const index = addable.findIndex((result) => resultKey(result) === activeKey);
    const atEnd = index === addable.length - 1;
    if (step > 0 && atEnd && hiddenGroupCount > 0) {
      // Arrowing past the last shown row draws the next page and moves into it.
      const nextCount = shownGroupCount + METAGROUP_PAGE_SIZE;
      const next = groupResults.slice(shownGroupCount, nextCount).find(isAddable);
      setShownGroupCount(nextCount);
      if (next) {
        setActiveKey(resultKey(next));
      }
      return;
    }
    const next = index === -1 ? 0 : (index + step + addable.length) % addable.length;
    setActiveKey(resultKey(addable[next]));
  };

  const renderSection = (heading: string, rows: AccessSearchResult[]) => {
    if (rows.length === 0) {
      return null;
    }
    return (
      <>
        <li>
          <h6 className="dropdown-header">{heading}</h6>
        </li>
        {rows.map((result) => {
          const key = resultKey(result);
          const already = existingRole(result.kind, result.name);
          return (
            <li key={key}>
              <button
                type="button"
                data-result-key={key}
                className={
                  "dropdown-item d-flex align-items-center gap-2" +
                  (key === activeKey && !already ? " active" : "")
                }
                disabled={!!already}
                // Keep focus in the search field, so the list doesn't lose its place.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(result)}
              >
                <span className="flex-grow-1 text-truncate">
                  <ResultLabel result={result} />
                </span>
                {already ? <span className="small">{ALREADY_AS[already]}</span> : null}
              </button>
            </li>
          );
        })}
      </>
    );
  };

  const showList = trimmed !== "";
  const pickedIsGroup = picked?.kind === "group";

  return (
    <div className="edit-project-search">
      <label htmlFor="edit-project-search-input" className="form-label fw-bold mb-1">
        Add users or metagroups
      </label>
      <div className="position-relative edit-project-search-field">
        <Icon type="magnifying-glass" className="edit-project-search-icon" />
        <input
          id="edit-project-search-input"
          ref={inputRef}
          type="search"
          className="form-control"
          placeholder="Search by username or metagroup..."
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls="edit-project-search-results"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              moveActive(event.key === "ArrowDown" ? 1 : -1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const active = addable.find((result) => resultKey(result) === activeKey);
              if (active) {
                pick(active);
              }
            } else if (event.key === "Escape" && query) {
              // Close the list instead of the whole dialog.
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
            }
          }}
        />
        {showList ? (
          <ul
            ref={listRef}
            id="edit-project-search-results"
            className="dropdown-menu show w-100 shadow-sm edit-project-search-results"
            aria-label="Search results"
          >
            {renderSection(ACL_USERS_LABEL, userResults)}
            {renderSection(ACL_METAGROUPS_LABEL, shownGroups)}
            {hiddenGroupCount > 0 ? (
              <li ref={moreRef} className="dropdown-item-text text-body-secondary small">
                Showing {shownGroups.length} of {groupResults.length.toLocaleString()} metagroups.
                Scroll for more, or keep typing to narrow the search.
              </li>
            ) : null}
            {loading ? (
              <li className="dropdown-item-text text-body-secondary">
                Searching...
                <span
                  className="spinner-border spinner-border-sm ms-2"
                  role="status"
                  aria-hidden="true"
                ></span>
              </li>
            ) : trimmed.length < METAGROUP_SEARCH_MIN_LENGTH ? (
              <li className="dropdown-item-text text-body-secondary">
                {results.length === 0 ? 'No user has the username "' + trimmed + '". ' : ""}
                Type at least {METAGROUP_SEARCH_MIN_LENGTH} characters to search metagroups.
              </li>
            ) : results.length === 0 ? (
              <li className="dropdown-item-text text-body-secondary">
                No users or metagroups match "{trimmed}". Enter a user's exact username.
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {picked ? (
        <div
          className="edit-project-pick mt-3"
          role="group"
          aria-label="Add to this project"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              // Cancel the add instead of closing the whole dialog.
              event.preventDefault();
              event.stopPropagation();
              cancelPick();
            } else if (event.key === "Enter" && event.target === roleRef.current && !disabled) {
              event.preventDefault();
              onAdd(picked, role, done);
            }
          }}
        >
          <div className="d-flex align-items-center flex-wrap gap-2">
            <span className="flex-grow-1 text-truncate">
              <ResultLabel result={picked} />
            </span>
            <label htmlFor="edit-project-pick-role" className="small mb-0">
              Role
            </label>
            <select
              id="edit-project-pick-role"
              ref={roleRef}
              className="form-select form-select-sm w-auto"
              value={role}
              onChange={(event) => setRole(event.target.value as AclRole)}
            >
              <option value="reader">{ROLE_LABEL.reader}</option>
              <option value="writer">{ROLE_LABEL.writer}</option>
              {pickedIsGroup ? null : (
                <option value="administrator">{ROLE_LABEL.administrator}</option>
              )}
            </select>
            <button className="btn btn-sm btn-secondary" type="button" onClick={cancelPick}>
              Cancel
            </button>
            <button
              className="btn btn-sm btn-primary"
              type="button"
              disabled={disabled}
              onClick={() => onAdd(picked, role, done)}
            >
              Add
            </button>
          </div>
          <p className="edit-project-pick-text mt-2 mb-0">
            {pickedIsGroup
              ? metagroupPermissionDescription(role === "writer" ? "writer" : "reader") +
                " " +
                METAGROUP_NEED_TO_KNOW
              : permissionDescription(role) + " " + USER_NEED_TO_KNOW}
          </p>
        </div>
      ) : null}
    </div>
  );
};

export default AccessSearch;

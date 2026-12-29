// What the screens and the background service ask about the debrid services: which are linked here,
// and whether one can fetch a release.
import { useEffect, useState } from "react";


import { describeSource } from "../game/sources.js";
import { pausedSource } from "./paused-hosts.js";
import { Http } from '@ps5-react/core';
import { DEBRID, createDebridHosts, debridURL } from './debrid-hosts.js';
import { debridMode, useDebridMode } from './debrid-mode.js';
import { services, useServices } from './download-services.js';

  var WAIT = 5e3;
  var hosts = createDebridHosts({ http: Http });
  var linkedDebrid = (saved = services()) => DEBRID.filter((service) => saved[service]);
  /** The saved mode, or "ask" when it names a service that is no longer linked. */
  var activeMode = (mode = debridMode(), saved = services()) => mode === "ask" || mode === "off" || saved[mode] ? mode : "ask";

  /**
   * The linked service that can fetch this very release, or "" when there is none, it is turned off,
   * it does not take the release's host or size, or its list cannot be read in a few seconds: the
   * download is then the normal one, with nothing asked or said.
   */
  async function debridFor(release) {
    const [service] = linkedDebrid();
    const url = debridURL(release);
    if (!service || !url || activeMode() === "off") return "";
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), WAIT);
    });
    try {
      const answer = await Promise.race([hosts.check(service, url, release.sizeBytes), late]);
      return answer?.state === "yes" ? service : "";
    } catch {
      return "";
    } finally {
      clearTimeout(timer);
    }
  }

// Only label sources whose existing host check actually supports them. A badge is
// compatibility, not a promise that the file is cached or that the account has quota.
  async function torboxSources(releases, check = debridFor) {
    const eligible = releases.filter(release => !pausedSource(release) &&
      describeSource(release).group !== "unavailable" && !release.parts &&
      !!debridURL(release));
    const matches = await Promise.all(eligible.map(async release =>
      await check(release) === "torbox" ? release.id : null));
    return new Set(matches.filter(id => id !== null));
  }

  const EMPTY = new Set();
  function useTorboxSources(game, visible = true) {
    const saved = useServices();
    const mode = useDebridMode();
    const enabled = visible && !game.homebrew && Boolean(saved.torbox) && mode !== "off";
    const [result, setResult] = useState(null);
    useEffect(() => {
      if (!enabled) return;
      let live = true;
      torboxSources(game.releases || []).then(ids => {
        if (live) setResult({ game, key: saved.torbox, mode, ids });
      }, () => {
        if (live) setResult({ game, key: saved.torbox, mode, ids: EMPTY });
      });
      return () => { live = false; };
    }, [game, enabled, saved.torbox, mode]);
    const ready = enabled && result?.game === game && result.key === saved.torbox && result.mode === mode;
    return { enabled, pending: enabled && !ready, ids: ready ? result.ids : EMPTY, prefer: enabled && mode === "torbox" };
  }

export { activeMode, debridFor, linkedDebrid, torboxSources, useTorboxSources };

// Which file hosts a debrid service can fetch a game from. The list is public: no key is sent.
// Only TorBox: Real-Debrid and Premiumize support none of the hosts the catalog shows (checked
// 2026-12-27), so they were taken out of Overdrive in 1.2.0.
import { webURL } from './download-sources.js';

  var DEBRID_NAMES = { torbox: "TorBox" };
  var DEBRID = Object.keys(DEBRID_NAMES);
  var TTL = 10 * 60e3;
  var DOMAIN = /^[a-z0-9][a-z0-9.-]*\.[a-z0-9]+$/;
  var URLS = {
    torbox: "https://api.torbox.app/v1/api/webdl/hosters"
  };

  // Each answer as [{ domains, up, limit }].
  var READ = {
    torbox: (body) => body.data.map((row) => ({ domains: row.domains, up: row.status === true, limit: row.per_link_size_limit }))
  };

  /** The page a debrid service is given for a release: a split set answers with its first volume's. */
  function debridURL(release) {
    if (!release || release.manifestUrl || release.headers && Object.keys(release.headers).length) return "";
    const source = release.parts ? release.parts[0]?.sources?.[0] : release;
    return source?.browserUrl || source?.url || "";
  }

  // `store` ({ read, write }) keeps the last good list between runs, so an unreachable service does
  // not hide every source it supports.
  function createDebridHosts({ http, now = Date.now, store = null }) {
    const lists = {};
    const pending = {};
    const retryAt = {};
    const usable = (rows) => Array.isArray(rows) && rows.length > 0 && rows.every((row) => row && Array.isArray(row.domains));
    function known(service) {
      if (!(service in lists)) {
        let rows = null;
        try {
          rows = store?.read()?.[service];
        } catch {
        }
        // Expired already: it is used at once and refreshed behind.
        lists[service] = usable(rows) ? { rows, until: 0 } : null;
      }
      return lists[service];
    }
    function refresh(service) {
      if (!pending[service]) pending[service] = fetchList(service).catch((error) => {
        retryAt[service] = now() + 30e3;
        throw error;
      }).finally(() => delete pending[service]);
      return pending[service];
    }
    async function list(service, signal) {
      const saved = known(service);
      if (saved && now() < saved.until) return saved.rows;
      if (saved) {
        if (now() >= (retryAt[service] ?? 0)) refresh(service).catch(() => {});
        return saved.rows;
      }
      // Cards can check many releases at once. Share the public host-list request.
      return signal ? fetchList(service, signal) : refresh(service);
    }
    async function fetchList(service, signal) {
      const response = await http.request(URLS[service], { signal, maxBytes: 1024 * 1024 });
      if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
      const rows = READ[service](JSON.parse(await response.text()));
      if (!usable(rows)) throw new Error("Empty host list");
      lists[service] = { rows, until: now() + TTL };
      try {
        store?.write({ [service]: rows });
      } catch {
      }
      return rows;
    }

    /**
     * { state, host, limitBytes }: "yes", "no", "offline" (the service cannot reach the host now),
     * "size" (the file is over the service's limit for the host), or "unknown" when the list could
     * not be read, which rules nothing out.
     */
    async function check(service, url, sizeBytes, { signal } = {}) {
      let host = "";
      try {
        host = webURL(url).host;
        const rows = await list(service, signal);
        const row = rows.find((entry) => Array.isArray(entry.domains) && entry.domains.some((value) => {
          const domain = String(value).toLowerCase();
          return DOMAIN.test(domain) && (host === domain || host.endsWith(`.${domain}`));
        }));
        if (!row) return { state: "no", host };
        if (!row.up) return { state: "offline", host };
        if (Number.isSafeInteger(row.limit) && row.limit > 0 && Number.isSafeInteger(sizeBytes) && sizeBytes > row.limit)
          return { state: "size", host, limitBytes: row.limit };
        return { state: "yes", host };
      } catch (error) {
        if (signal?.aborted || error.name === "AbortError") throw error;
        return { state: host ? "unknown" : "no", host };
      }
    }
    /** Whether a list is at hand, fresh or saved: without one, "not supported" is only "not known". */
    const ready = (service) => Boolean(known(service));
    return { check, ready, load: (service) => list(service) };
  }

export { createDebridHosts, DEBRID, DEBRID_NAMES, debridURL };

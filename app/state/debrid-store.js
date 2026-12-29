// The last list of file hosts TorBox answered with, kept on the console's disk beside the settings.
// It holds no key: the list is public. The app and the background service each write the whole file.
import { loadList, saveList } from './saved.js';

  var FILE = "debrid-hosts.json";
  var hostStore = {
    read: () => loadList(FILE, "debrid hosts"),
    write: (lists) => saveList(FILE, "debrid hosts", lists)
  };

export { hostStore };

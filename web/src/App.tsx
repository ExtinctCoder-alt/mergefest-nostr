import { useEffect, useState, type MouseEvent } from "react";
import { Admin } from "./components/Admin";
import { Composer } from "./components/Composer";
import { ConnectionStatus } from "./components/ConnectionStatus";
import { EditProfile } from "./components/EditProfile";
import { Feed } from "./components/Feed";
import { Join } from "./components/Join";
import { SharedPost } from "./components/SharedPost";
import type { CalendarEvent } from "./lib/events";
import { canHostEvents, useHandles, useRoles } from "./lib/handles";
import { forgetSecretKey, loadSecretKey, publicKeyOf, saveSecretKey, shortKey } from "./lib/keys";
import { RELAY_URL, useRelay } from "./lib/relay";

function currentPostCode() {
  return new URLSearchParams(window.location.search).get("post");
}

export default function App() {
  const [postCode, setPostCode] = useState(currentPostCode);
  useEffect(() => {
    const update = () => setPostCode(currentPostCode());
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  function navigatePost(event: MouseEvent) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[data-post-route]");
    if (!link) return;
    event.preventDefault();
    if (link.href === window.location.href) return;
    window.history.pushState(null, "", link.href);
    setPostCode(currentPostCode());
  }

  const [secretKey, setSecretKey] = useState(loadSecretKey);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [roleVersion, setRoleVersion] = useState(0);
  const { relay, status, error } = useRelay(RELAY_URL);
  const { handles, reload } = useHandles(relay);
  const roles = useRoles(relay, roleVersion);

  const pubkey = secretKey ? publicKeyOf(secretKey) : null;
  const myHandle = pubkey ? handles.get(pubkey) : undefined;
  const myRole = pubkey ? roles.get(pubkey) : undefined;
  const allowEvents = canHostEvents(myRole);

  function rememberKey(key: Uint8Array) {
    saveSecretKey(key);
    setSecretKey(key);
    reload();
    setRoleVersion((v) => v + 1);
  }

  function logOut() {
    const sure = window.confirm(
      "Your key is only saved in this browser. If you haven't kept a copy, you won't be able to post as this account again. Log out?",
    );
    if (!sure) return;
    forgetSecretKey();
    setSecretKey(null);
    setEditingEvent(null);
    setEditingProfile(false);
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>Chaupal</h1>
          <ConnectionStatus status={status} />
        </div>
        {pubkey && (
          <div className="me">
            <span>{myHandle ? `@${myHandle}` : shortKey(pubkey)}</span>
            {postCode === null && (
              <button
                type="button"
                className="link"
                onClick={() => setEditingProfile((open) => !open)}
              >
                {editingProfile ? "Close profile" : "Edit profile"}
              </button>
            )}
            <button type="button" className="link" onClick={logOut}>
              Log out
            </button>
          </div>
        )}
      </header>

      <main onClick={navigatePost}>
        {error && <p className="error">{error}</p>}
        {postCode !== null ? (
          <SharedPost
            key={postCode}
            code={postCode}
            relay={relay}
            connected={status === "connected"}
            handles={handles}
          />
        ) : secretKey ? (
          <Admin key={pubkey} secretKey={secretKey} handles={handles}>
            {relay && (
              <>
                {editingProfile && pubkey && (
                  <EditProfile
                    key={pubkey}
                    relay={relay}
                    secretKey={secretKey}
                    pubkey={pubkey}
                    connected={status === "connected"}
                    onClose={() => setEditingProfile(false)}
                  />
                )}
                <Composer
                  key={editingEvent ? editingEvent.id : "new"}
                  relay={relay}
                  secretKey={secretKey}
                  connected={status === "connected"}
                  canCreateEvents={allowEvents}
                  editingEvent={editingEvent}
                  onCancelEdit={() => setEditingEvent(null)}
                />
                <Feed
                  relay={relay}
                  handles={handles}
                  secretKey={secretKey}
                  connected={status === "connected"}
                  currentPubkey={pubkey}
                  canCreateEvents={allowEvents}
                  onEditEvent={(ev) => {
                    setEditingEvent(ev);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              </>
            )}
          </Admin>
        ) : (
          <>
            <Join relay={relay} onReady={rememberKey} />
            {relay && <Feed relay={relay} handles={handles} />}
          </>
        )}
      </main>
    </div>
  );
}

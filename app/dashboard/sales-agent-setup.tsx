"use client";

import { useEffect, useState, type FormEvent } from "react";

type SalesProfile = {
  business: string;
  offer: string;
  idealCustomer: string;
  proof: string;
  priceFrom: string;
  discountLimit: string;
  mode: "Approval" | "Assisted" | "Autopilot";
};

type SalesConversation = {
  id: string;
  channel: string;
  customerName: string;
  customerMessage: string;
  replyDraft: string;
  status: "Needs review" | "Approved" | "Sent" | "Closed";
  createdAt: string;
  followUpAt: string | null;
};

const KEY = "leadhunt-sales-agent-profile-v1";
const EMPTY: SalesProfile = {
  business: "",
  offer: "",
  idealCustomer: "",
  proof: "",
  priceFrom: "",
  discountLimit: "0",
  mode: "Approval",
};

export default function SalesAgentSetup({ cloudToken }: { cloudToken: string }) {
  const [profile, setProfile] = useState<SalesProfile>(EMPTY);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncMessage, setSyncMessage] = useState("Waiting for cloud workspace...");
  const [customerName, setCustomerName] = useState("");
  const [customerMessage, setCustomerMessage] = useState("");
  const [channel, setChannel] = useState("Email");
  const [replyDraft, setReplyDraft] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyError, setReplyError] = useState("");
  const [conversations, setConversations] = useState<SalesConversation[]>([]);
  const [historyMessage, setHistoryMessage] = useState("Loading conversation history...");
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState("Browser reminders are off.");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SalesProfile>;
        setProfile({ ...EMPTY, ...parsed });
      }
    } catch {
      // Keep the editable defaults.
    }
  }, []);

  useEffect(() => {
    if (!cloudToken) return;
    let active = true;
    async function loadProfile() {
      try {
        const response = await fetch("/api/sales-profile", {
          headers: { Authorization: "Bearer " + cloudToken },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Cloud profile unavailable.");
        if (data.profile && active) {
          const loaded = { ...EMPTY, ...data.profile } as SalesProfile;
          setProfile(loaded);
          localStorage.setItem(KEY, JSON.stringify(loaded));
        }
        if (active) setSyncMessage("Cloud profile connected.");
      } catch {
        if (active) setSyncMessage("Cloud profile could not be loaded; local copy is available.");
      }
    }
    void loadProfile();
    return () => {
      active = false;
    };
  }, [cloudToken]);

  useEffect(() => {
    if (!cloudToken) {
      setHistoryMessage("Connect your cloud workspace to keep conversation history.");
      return;
    }
    let active = true;
    async function loadHistory() {
      try {
        const response = await fetch("/api/sales-agent/conversations", {
          headers: { Authorization: "Bearer " + cloudToken },
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "History unavailable.");
        if (active) {
          setConversations(Array.isArray(data.conversations) ? data.conversations as SalesConversation[] : []);
          setHistoryMessage("Conversation history synced.");
        }
      } catch {
        if (active) setHistoryMessage("Could not load saved conversation history.");
      }
    }
    void loadHistory();
    return () => { active = false; };
  }, [cloudToken]);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission === "granted") {
      setNotificationsEnabled(true);
      setNotificationMessage("Browser reminders are enabled while this dashboard is open.");
    }
  }, []);

  useEffect(() => {
    if (!notificationsEnabled || typeof window === "undefined" || !("Notification" in window)) return;
    function checkDueReminders() {
      const now = Date.now();
      conversations.forEach((conversation) => {
        if (!conversation.followUpAt || conversation.status === "Closed") return;
        const dueAt = new Date(conversation.followUpAt).getTime();
        if (!Number.isFinite(dueAt) || dueAt > now) return;
        const notificationKey = "leadhunt-followup-notified:" + conversation.id + ":" + conversation.followUpAt;
        if (localStorage.getItem(notificationKey)) return;
        try {
          new Notification("LeadHunt AI: follow-up due", {
            body: (conversation.customerName || "Customer") + " · " + conversation.channel + " — follow-up reminder is due.",
            tag: notificationKey,
          });
          localStorage.setItem(notificationKey, "1");
        } catch {
          setNotificationMessage("Browser could not show a reminder notification.");
        }
      });
    }
    checkDueReminders();
    const intervalId = window.setInterval(checkDueReminders, 60000);
    return () => window.clearInterval(intervalId);
  }, [conversations, notificationsEnabled]);

  async function enableBrowserNotifications() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotificationMessage("This browser does not support notifications.");
      return;
    }
    try {
      const permission = Notification.permission === "default"
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission === "granted") {
        setNotificationsEnabled(true);
        setNotificationMessage("Browser reminders are enabled while this dashboard is open.");
      } else {
        setNotificationsEnabled(false);
        setNotificationMessage("Notifications are blocked. Allow them in your browser site settings to enable reminders.");
      }
    } catch {
      setNotificationMessage("Could not enable browser notifications in this browser.");
    }
  }

  async function updateConversation(id: string, updates: { status?: SalesConversation["status"]; followUpAt?: string | null }) {
    try {
      const response = await fetch("/api/sales-agent/conversations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + cloudToken },
        body: JSON.stringify({ id, ...updates }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update status.");
      setConversations(current => current.map(item => item.id === id ? data.conversation as SalesConversation : item));
      setHistoryMessage("Conversation updated.");
    } catch (error) {
      setHistoryMessage(error instanceof Error ? error.message : "Could not update status.");
    }
  }

  function update(field: keyof SalesProfile, value: string) {
    setProfile((current) => ({ ...current, [field]: value }));
    setSaved(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      localStorage.setItem(KEY, JSON.stringify(profile));
      if (cloudToken) {
        const response = await fetch("/api/sales-profile", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + cloudToken,
          },
          body: JSON.stringify(profile),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Cloud save failed.");
        setSyncMessage("Saved and synced to your cloud workspace.");
      } else {
        setSyncMessage("Saved on this device. Cloud workspace is not connected.");
      }
      setSaved(true);
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Cloud sync failed; local copy remains saved.");
      setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  async function generateReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cloudToken) {
      setReplyError("Connect the cloud workspace before generating a reply.");
      return;
    }
    setReplyBusy(true);
    setReplyError("");
    setReplyDraft("");
    try {
      const response = await fetch("/api/sales-agent/reply", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + cloudToken,
        },
        body: JSON.stringify({ customerName, customerMessage, channel }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not generate a reply.");
      const generatedDraft = typeof data.draft === "string" ? data.draft : "";
      setReplyDraft(generatedDraft);
      const saveResponse = await fetch("/api/sales-agent/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + cloudToken },
        body: JSON.stringify({ customerName, customerMessage, channel, replyDraft: generatedDraft }),
      });
      const savedData = await saveResponse.json();
      if (!saveResponse.ok) throw new Error(savedData.error || "Reply generated, but conversation history could not be saved.");
      setConversations(current => [savedData.conversation as SalesConversation, ...current].slice(0, 25));
      setHistoryMessage("Reply draft saved to conversation history.");
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : "Reply generation failed.");
    } finally {
      setReplyBusy(false);
    }
  }

  const today = new Date();
  const todayKey = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  const activeFollowUps = conversations.filter(item => item.followUpAt && item.status !== "Closed");
  const overdueFollowUps = activeFollowUps.filter(item => new Date(item.followUpAt as string).getTime() < new Date(todayKey + "T00:00:00").getTime()).length;
  const dueTodayFollowUps = activeFollowUps.filter(item => {
    const date = new Date(item.followUpAt as string);
    const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    return key === todayKey;
  }).length;
  const upcomingFollowUps = activeFollowUps.filter(item => new Date(item.followUpAt as string).getTime() >= new Date(todayKey + "T00:00:00").getTime() + 86400000).length;

  return (
    <section className="panel sales-agent-panel" id="sales-agent">
      <div className="panel-title">
        <div>
          <span className="panel-icon purple">✦</span>
          <div>
            <h2>AI Sales Agent setup</h2>
            <p>Teach LeadHunt what you sell, who you serve and what it may offer.</p>
          </div>
        </div>
        <span className="todo-tag">FOUNDATION</span>
      </div>

      <form className="sales-agent-form" onSubmit={save}>
        <label>
          Business name
          <input value={profile.business} onChange={(event) => update("business", event.target.value)} placeholder="Your company or brand" maxLength={120} />
        </label>
        <label>
          What do you sell, and what result do customers get?
          <textarea value={profile.offer} onChange={(event) => update("offer", event.target.value)} placeholder="Describe services, deliverables and customer benefits." maxLength={2000} rows={3} />
        </label>
        <label>
          Who is your ideal customer?
          <textarea value={profile.idealCustomer} onChange={(event) => update("idealCustomer", event.target.value)} placeholder="Industry, company size, location, decision-maker and typical need." maxLength={1200} rows={2} />
        </label>
        <label>
          Proof, guarantees or FAQs the agent may mention
          <textarea value={profile.proof} onChange={(event) => update("proof", event.target.value)} placeholder="Only add claims you can substantiate." maxLength={1200} rows={2} />
        </label>
        <div className="sales-agent-grid">
          <label>
            Minimum price (optional)
            <input inputMode="decimal" value={profile.priceFrom} onChange={(event) => update("priceFrom", event.target.value)} placeholder="e.g. 500" maxLength={30} />
          </label>
          <label>
            Maximum discount (%)
            <input type="number" min="0" max="100" value={profile.discountLimit} onChange={(event) => update("discountLimit", event.target.value)} />
          </label>
        </div>
        <label>
          Agent autonomy
          <select value={profile.mode} onChange={(event) => update("mode", event.target.value as SalesProfile["mode"])}>
            <option>Approval</option>
            <option>Assisted</option>
            <option>Autopilot</option>
          </select>
        </label>
        <p className="sales-agent-sync" role="status">{syncMessage}</p>
        <p className="sales-agent-safety">
          Safety default: this profile saves instructions in your workspace. No customer messages are sent automatically. Autonomous replies and deal closing still need connected integrations and clear operating limits.
        </p>
        <div className="sales-agent-actions">
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving..." : "Save sales profile"}</button>
          {saved && <span role="status">Profile saved.</span>}
        </div>
      </form>

      <section className="sales-agent-reply">
        <h3>Customer reply assistant</h3>
        <p>Paste a customer message and generate a suggested response using your saved business profile.</p>
        <form className="sales-agent-form" onSubmit={generateReply}>
          <label>
            Customer name (optional)
            <input value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={120} placeholder="Customer name" />
          </label>
          <label>
            Channel
            <select value={channel} onChange={(event) => setChannel(event.target.value)}>
              <option>Email</option>
              <option>Website chat</option>
              <option>WhatsApp</option>
              <option>LinkedIn</option>
              <option>Instagram</option>
            </select>
          </label>
          <label>
            Customer message
            <textarea value={customerMessage} onChange={(event) => setCustomerMessage(event.target.value)} rows={4} maxLength={5000} required placeholder="Paste the customer's question or message here." />
          </label>
          <div className="sales-agent-actions">
            <button className="btn btn-primary" type="submit" disabled={replyBusy || !customerMessage.trim()}>
              {replyBusy ? "Generating..." : "Generate reply draft"}
            </button>
          </div>
        </form>
        {replyError && <p className="sales-agent-error" role="alert">{replyError}</p>}
        {replyDraft && (
          <div className="sales-agent-draft">
            <label>
              Suggested reply — review before sending
              <textarea value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} rows={7} />
            </label>
            <button className="btn" type="button" onClick={() => { void navigator.clipboard?.writeText(replyDraft); }}>Copy reply</button>
            <p>Nothing is sent automatically. Check facts, price and commitments before sending.</p>
          </div>
        )}
      </section>

      <section className="sales-agent-reply">
        <h3>Recent customer conversations</h3>
        <div className="sales-agent-actions">
          <button className="btn" type="button" onClick={() => void enableBrowserNotifications()} disabled={notificationsEnabled}>
            {notificationsEnabled ? "Browser notifications enabled" : "Enable browser notifications"}
          </button>
          <span className="sales-agent-sync" role="status">{notificationMessage}</span>
        </div>
        <p className="sales-agent-safety">Reminder notifications appear when this dashboard is open in a supported browser. This is not an always-on background push service.</p>
        <div className="sales-followup-summary" aria-label="Follow-up summary">
          <div><strong>{overdueFollowUps}</strong><span>Overdue</span></div>
          <div><strong>{dueTodayFollowUps}</strong><span>Due today</span></div>
          <div><strong>{upcomingFollowUps}</strong><span>Upcoming</span></div>
        </div>
        <p className="sales-agent-sync" role="status">{historyMessage}</p>
        {conversations.length === 0 ? (
          <p>No saved conversations yet. Generated reply drafts will appear here.</p>
        ) : (
          <div className="sales-agent-history">
            {conversations.map((conversation) => (
              <article className="sales-agent-draft" key={conversation.id}>
                <div className="sales-agent-actions">
                  <strong>{conversation.customerName || "Customer"} · {conversation.channel}</strong>
                  <span>{new Date(conversation.createdAt).toLocaleString()}</span>
                </div>
                <p><strong>Customer:</strong> {conversation.customerMessage}</p>
                <label>
                  Saved reply draft
                  <textarea value={conversation.replyDraft} readOnly rows={4} />
                </label>
                <div className="sales-agent-actions">
                  <label>
                    Status
                    <select value={conversation.status} onChange={(event) => void updateConversation(conversation.id, { status: event.target.value as SalesConversation["status"] })}>
                      <option>Needs review</option>
                      <option>Approved</option>
                      <option>Sent</option>
                      <option>Closed</option>
                    </select>
                  </label>
                  <label>
                    Follow-up reminder
                    <input
                      type="datetime-local"
                      value={conversation.followUpAt ? new Date(new Date(conversation.followUpAt).getTime() - new Date(conversation.followUpAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
                      onChange={(event) => void updateConversation(conversation.id, { followUpAt: event.target.value ? new Date(event.target.value).toISOString() : null })}
                    />
                  </label>
                  <button className="btn" type="button" onClick={() => { void navigator.clipboard?.writeText(conversation.replyDraft); }}>Copy saved reply</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

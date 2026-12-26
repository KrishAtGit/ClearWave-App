import { useState, type SubmitEvent } from "react";
import { api, type Match, type Proposal, type ProposalInput } from "../lib/api";
import { money } from "../lib/format";

function searchUrl(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

function defaultMessage(match: Match, sampleTitle: string): string {
  return [
    "Hello,",
    `I made the recording "${sampleTitle}". I believe it is used in "${match.title}" by ${match.artists.join(", ")}` +
      `${match.isrc ? ` (ISRC ${match.isrc})` : ""}.`,
    "I would like to agree a licence for this use. My proposed fee and a payment link are below. " +
      "I can send the original recording and answer any questions.",
    "Thank you",
  ].join("\n\n");
}

function emailText(proposal: Proposal): string {
  return `${proposal.message}\n\nProposed fee: ${money.format(proposal.amount)}\nPay here: ${proposal.payment_url}`;
}

function mailtoLink(proposal: Proposal, songTitle: string): string {
  const subject = encodeURIComponent(`Sample licence for "${songTitle}"`);
  // email line breaks are CRLF
  const body = encodeURIComponent(emailText(proposal).replace(/\r?\n/g, "\r\n"));
  return `mailto:${encodeURIComponent(proposal.recipient_email)}?subject=${subject}&body=${body}`;
}

export default function ProposalSection({
  claimId,
  sampleTitle,
  match,
  onSaved,
}: {
  claimId: string;
  sampleTitle: string;
  match: Match;
  onSaved: (updated: Match) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { proposal } = match;

  async function save(input: ProposalInput) {
    setSaving(true);
    setError(null);
    setCopied(false);
    try {
      onSaved(await api.saveProposal(claimId, match.id, input));
      setEditing(false);
    } catch (err) {
      console.error("Saving the proposal failed: ", err);
      setError("Could not save the proposal. Check the email address and payment link, then try again.");
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save({
      recipient_name: String(form.get("recipient_name")),
      recipient_email: String(form.get("recipient_email")),
      amount: Number(form.get("amount")),
      payment_url: String(form.get("payment_url")),
      message: String(form.get("message")),
      sent: false,
    });
  }

  async function copyText(saved: Proposal) {
    setError(null);
    try {
      await navigator.clipboard.writeText(emailText(saved));
      setCopied(true);
    } catch (err) {
      console.error("Copying the proposal failed: ", err);
      setError("Your browser blocked copying. Use the email button instead.");
    }
  }

  const id = (name: string) => `${name}-${match.id}`;

  return (
    <section className="panel" aria-labelledby={id("proposal")}>
      <h3 id={id("proposal")}>Proposal</h3>

      {!editing && !proposal && (
        <>
          <p className="hint">Ask the rights holder for a fee, with a link where they can pay you.</p>
          <button type="button" onClick={() => setEditing(true)}>
            Write a proposal
          </button>
        </>
      )}

      {!editing && proposal && (
        <>
          <p className="proposal-summary">
            <strong>{money.format(proposal.amount)}</strong> from {proposal.recipient_name}
          </p>
          <p className="hint">
            {proposal.recipient_email}
            {" · "}
            {proposal.sent_at ? `Sent ${new Date(proposal.sent_at).toLocaleDateString()}` : "Draft, not sent yet"}
          </p>
          <div className="actions">
            <a className="button" href={mailtoLink(proposal, match.title)}>
              Open in email app
            </a>
            <button type="button" className="secondary" onClick={() => copyText(proposal)}>
              {copied ? "Copied" : "Copy text"}
            </button>
            {!proposal.sent_at && (
              <button
                type="button"
                className="secondary"
                disabled={saving}
                onClick={() => save({ ...proposal, sent: true })}
              >
                Mark as sent
              </button>
            )}
            <button type="button" className="link" onClick={() => setEditing(true)}>
              Edit
            </button>
          </div>
        </>
      )}

      {editing && (
        <form onSubmit={handleSubmit} aria-labelledby={id("proposal")}>
          {(match.label || match.composers.length > 0) && (
            <p className="hint">
              Find a contact:{" "}
              {match.label && (
                <a
                  href={searchUrl(`"${match.label}" record label licensing contact`)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {match.label}
                </a>
              )}
              {match.composers.map((name, i) => (
                <span key={name}>
                  {(i > 0 || match.label) && ", "}
                  <a href={searchUrl(`"${name}" songwriter music publisher`)} target="_blank" rel="noopener noreferrer">
                    {name}
                  </a>
                </span>
              ))}
            </p>
          )}
          <div className="fields">
            <div className="field">
              <label htmlFor={id("to-name")}>Who to ask</label>
              <input
                id={id("to-name")}
                name="recipient_name"
                required
                maxLength={200}
                autoComplete="off"
                defaultValue={proposal?.recipient_name ?? match.label ?? match.artists[0]}
              />
            </div>
            <div className="field">
              <label htmlFor={id("to-email")}>Their email</label>
              <input
                id={id("to-email")}
                name="recipient_email"
                type="email"
                required
                autoComplete="off"
                placeholder="licensing@label.com"
                defaultValue={proposal?.recipient_email}
              />
            </div>
            <div className="field">
              <label htmlFor={id("amount")}>Fee in US dollars</label>
              <input
                id={id("amount")}
                name="amount"
                type="number"
                min={0.01}
                max={1_000_000_000}
                step={0.01}
                required
                // the estimate is the starting point; an estimate of 0 can't be asked for
                defaultValue={proposal?.amount ?? (match.estimated_value || undefined)}
              />
            </div>
            <div className="field">
              <label htmlFor={id("pay")}>Your payment link</label>
              <input
                id={id("pay")}
                name="payment_url"
                type="url"
                required
                maxLength={500}
                pattern="https://.*"
                title="A link starting with https://"
                placeholder="https://paypal.me/yourname"
                defaultValue={proposal?.payment_url}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor={id("message")}>Message</label>
            <textarea
              id={id("message")}
              name="message"
              rows={10}
              required
              maxLength={5000}
              aria-describedby={id("message-help")}
              defaultValue={proposal?.message ?? defaultMessage(match, sampleTitle)}
            />
            <p className="hint" id={id("message-help")}>
              The fee and payment link are added at the end. You send the email yourself, so replies come to you.
            </p>
          </div>
          <div className="actions">
            <button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save proposal"}
            </button>
            <button type="button" className="link" disabled={saving} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

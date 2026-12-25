// What each part of /panel is for and how to use it, in one place.
import { MAX_MAINTENANCE_HOURS, MAX_NOTICE_DAYS } from '@/lib/maintenance';
import type { GuideContent } from './parts';

const days = (s: number) => (s % 86400 === 0 ? `${s / 86400} days` : s % 3600 === 0 ? `${s / 3600} hours` : `${s} seconds`);

export const CLAIM_GUIDE: GuideContent = {
  title: 'How to claim your anchor',
  steps: [
    <>
      Make sure your domain&apos;s <span className="as-mono">/.well-known/stellar.toml</span> has a <span className="as-mono">SIGNING_KEY</span>{' '}
      and that you hold its secret. Anchors with SEP-10 already have one.
    </>,
    <>Connect the wallet that should operate the anchor; it needs a little XLM for the fee. The message to sign names this wallet.</>,
    <>
      Under Claim an anchor, choose yours. It shows the key our reporters recorded on-chain from your stellar.toml; they check it every 20 minutes, so
      a key you just added shows up within the hour.
    </>,
    <>
      Sign the message with the <span className="as-mono">SIGNING_KEY</span> secret on your own machine, for example with the command shown. Never paste
      that secret into a website, this one included.
    </>,
    <>
      Paste the 128-character signature and press Claim; approve the transaction in your wallet. Your public card then shows{' '}
      <strong className="text-as-ink">Verified operator</strong>.
    </>,
  ],
  note: 'A signature works once, for this wallet only. A record that holds stake can only change hands after its current operator withdraws it.',
};

export const MAINTENANCE_GUIDE: GuideContent = {
  title: 'How to announce maintenance',
  steps: [
    <>Claim your anchor first: only its claimed operator can announce.</>,
    <>Write a short note about the work and publish it where your users look, for example your status page. Only its SHA-256 goes on-chain.</>,
    <>
      Enter the start and end in UTC. A window starts at most {MAX_NOTICE_DAYS} days from now and lasts at most {MAX_MAINTENANCE_HOURS} hours. Press
      Announce maintenance and approve in your wallet.
    </>,
    <>Your public card shows the window. Contracts that ask AnchorGuard are told Maintenance while it runs, so they can send payments elsewhere.</>,
    <>Finished early or postponed? Cancel it, then announce the new time. The card shows that it was cancelled.</>,
  ],
  note: 'A window never changes the score: failed checks during it still count toward uptime, as they do for every anchor.',
};

export const RETIRE_GUIDE: GuideContent = {
  title: 'How to retire your anchor',
  steps: [
    <>Retire an anchor that has stopped for good. For planned downtime, announce maintenance instead.</>,
    <>Publish a statement: why it closes and what its users should do. Only its SHA-256 goes on-chain.</>,
    <>Paste the statement, type the anchor&apos;s id to confirm, press Retire and approve in your wallet.</>,
    <>The anchor is shown as closed and is no longer measured or ranked; the oracle refuses new cards for it. Its record and history stay.</>,
    <>Stake on the record can still be withdrawn.</>,
  ],
  note: 'You cannot undo it yourself: only the contracts’ admins can put the anchor back.',
};

export const stakeGuide = (minStakeXlm: number, cooldown: string): GuideContent => ({
  title: 'What the stake is for',
  steps: [
    <>Stake is XLM you lock on your anchor&apos;s record. It does not change the score; it shows you stand behind your anchor.</>,
    <>To open a dispute, the record needs at least {minStakeXlm} XLM. It is checked, never taken.</>,
    <>Add stake: enter an amount, press Add stake and approve in your wallet.</>,
    <>To take it back: enter the amount and press Request withdrawal, wait for the cooldown{cooldown ? ` (${cooldown})` : ''}, then press Withdraw.</>,
  ],
});

export const disputeGuide = (cooldownSeconds: number): GuideContent => ({
  title: 'How a dispute works',
  steps: [
    <>Dispute the current card when you believe it is wrong, for example when your anchor was up but a reporter could not reach it.</>,
    <>Write what shows it: links to your status page, an announcement, logs, and what each one shows. The admins read this text.</>,
    <>Pick a reason code (1 if unsure), press Open dispute and approve in your wallet.</>,
    <>The admins see your evidence beside both reporters&apos; measurements and decide; the reporters then vote that way, usually within a day.</>,
    <>Upheld: the card&apos;s score is withheld until the next card. Rejected: you can open the next dispute after {days(cooldownSeconds)}.</>,
  ],
  note: 'One dispute per card.',
});

export const DECISION_GUIDE: GuideContent = {
  title: 'How to decide a dispute',
  steps: [
    <>Read the operator&apos;s evidence, then both reporters&apos; cards for the disputed window and the suggestion.</>,
    <>
      <strong className="text-as-ink">Uphold</strong> when the card is wrong (for example only one reporter saw the outage).{' '}
      <strong className="text-as-ink">Reject</strong> when the card shows what really happened.
    </>,
    <>Press your choice: the wallet asks you to sign a message. It is not a transaction and costs nothing.</>,
    <>A second admin signer does the same. When the signatures reach the threshold, the reporters vote that way within 20 minutes.</>,
  ],
  note: 'When both reporters saw an outage, it was real; whether it should count (say, maintenance announced in advance) is your call from the evidence. A new dispute is announced on the admins’ Telegram.',
};

export const QUEUE_GUIDE: GuideContent = {
  title: 'How to change a contract',
  steps: [
    <>Choose the contract and the action, fill in its fields and say what it is for. Press Propose and sign: your wallet signs the transaction, nothing is sent yet.</>,
    <>Tell another admin signer. They open this panel and press Sign on the item.</>,
    <>When the item shows Ready to send, anyone of you presses Send to the network.</>,
    <>To drop an item, press Reject: the wallet asks for a signed message, no fee.</>,
  ],
  note: 'Propose one change at a time: each item uses the admin account’s next sequence number, so when one is sent the others turn Stale and must be proposed again. An item stays valid for 7 days.',
};

export const WAITING_GUIDE: GuideContent = {
  title: 'Why changes wait',
  steps: [
    <>Upgrades and shorter time locks wait out the contract&apos;s time lock after they are proposed, so anyone watching can see them coming.</>,
    <>Once a change shows Ready, execute it with Propose a change above (for example Execute the proposed upgrade), signed like any other change.</>,
    <>An admin handover takes effect only when the new admin accepts it, also with Propose a change.</>,
  ],
};

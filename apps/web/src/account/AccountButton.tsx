// The account, at the top bar's right, as Excel's: signed out, "Sign in", which opens the
// sign-in dialog (an email, then the code sent to it); signed in, a circle with the account's
// initials, whose menu has its email and Sign out.

import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';

import { Icon } from '../sheet/ribbon/Icon.tsx';
import {
  type Account,
  finishSignIn,
  messageOf,
  type Result,
  signOut,
  startSignIn,
  useAccount,
} from './account.ts';
import { initialsOf } from './initials.ts';
import './account.css';

/** `afterClose` gives the keyboard back where it belongs once a dialog or the menu closes. */
export function AccountButton({ afterClose }: { afterClose?: (() => void) | undefined }) {
  const account = useAccount();
  const [dialog, setDialog] = useState<'sign-in' | 'sign-out-failed'>();
  const [problem, setProblem] = useState<Result>();
  const close = () => {
    setDialog(undefined);
    afterClose?.();
  };
  return (
    <div className="account">
      {account === undefined ? (
        <button type="button" className="account-sign-in" onClick={() => setDialog('sign-in')}>
          Sign in
        </button>
      ) : (
        <AccountMenu
          account={account}
          afterClose={afterClose}
          signOut={async () => {
            const result = await signOut();
            if (!result.ok) {
              setProblem(result);
              setDialog('sign-out-failed');
            }
          }}
        />
      )}
      {dialog === 'sign-in' && <SignInDialog close={close} />}
      {dialog === 'sign-out-failed' && problem !== undefined && !problem.ok && (
        <AccountDialog title="Sign out" close={close}>
          <p className="account-error" role="alert">
            {problem.problem === 'offline'
              ? "You're offline. Connect to the internet to sign out."
              : "Signing out isn't available right now. Try again later."}
          </p>
          <div className="account-buttons">
            <button type="button" className="primary" onClick={close}>
              OK
            </button>
          </div>
        </AccountDialog>
      )}
    </div>
  );
}

function AccountMenu({
  account,
  afterClose,
  signOut: onSignOut,
}: {
  account: Account;
  afterClose: (() => void) | undefined;
  signOut: () => Promise<void>;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const initials = initialsOf(account.email);
  return (
    <>
      <button
        type="button"
        className="account-me"
        aria-label={`Account manager for ${account.email}`}
        aria-haspopup="menu"
        popoverTarget={id}
      >
        {initials}
      </button>
      <div
        id={id}
        ref={menu}
        className="account-menu"
        role="menu"
        aria-label="Account"
        popover="auto"
        onToggle={(e) => {
          if (e.newState === 'open') e.currentTarget.querySelector('button')?.focus();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab') e.currentTarget.hidePopover();
        }}
      >
        <div className="account-card">
          <span className="account-me account-me-large" aria-hidden="true">
            {initials}
          </span>
          <span className="account-email">{account.email}</span>
        </div>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            menu.current?.hidePopover();
            afterClose?.();
            void onSignOut();
          }}
        >
          Sign out
        </button>
      </div>
    </>
  );
}

/** Excel's dialog: a card over a dimmed page, its title in green, ✕ at its top right. */
export function AccountDialog({
  title,
  close,
  children,
  onSubmit,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  onSubmit?: ((event: FormEvent<HTMLFormElement>) => void) | undefined;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // The keyboard starts in the field, as Excel's dialogs do, not on ✕.
    dialog?.querySelector('input')?.focus();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="account-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.(e);
        }}
      >
        <header className="account-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={close}>
            <Icon icon="dismiss" />
          </button>
        </header>
        {children}
      </form>
    </dialog>
  );
}

export function SignInDialog({ close }: { close: () => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(() =>
    navigator.onLine ? undefined : messageOf('offline'),
  );
  const field = useRef<HTMLInputElement>(null);
  const errorId = useId();

  // Offline while the dialog is open: it says so; back online, it stops saying it.
  useEffect(() => {
    const offline = () => setProblem(messageOf('offline'));
    const online = () =>
      setProblem((shown) => (shown === messageOf('offline') ? undefined : shown));
    addEventListener('offline', offline);
    addEventListener('online', online);
    return () => {
      removeEventListener('offline', offline);
      removeEventListener('online', online);
    };
  }, []);

  async function run(action: () => Promise<Result>, then: () => void) {
    setBusy(true);
    setProblem(undefined);
    const result = await action();
    setBusy(false);
    if (result.ok) then();
    else {
      setProblem(messageOf(result.problem, result.retryAfter));
      field.current?.focus();
    }
  }

  const sendCode = () =>
    run(
      () => startSignIn(email),
      () => {
        setCode('');
        setStep('code');
      },
    );

  const invalid = problem !== undefined;
  const error = invalid ? (
    <p id={errorId} className="account-error" role="alert">
      {problem}
    </p>
  ) : null;

  if (step === 'email') {
    return (
      <AccountDialog
        key="email"
        title="Sign in"
        close={close}
        onSubmit={() => {
          if (email.trim() === '') {
            setProblem(messageOf('invalid_email'));
            field.current?.focus();
          } else void sendCode();
        }}
      >
        <label className="account-field">
          <span>Email</span>
          <input
            ref={field}
            type="email"
            autoComplete="email"
            spellCheck={false}
            value={email}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? errorId : undefined}
            onChange={(e) => setEmail(e.currentTarget.value)}
          />
        </label>
        {error}
        <div className="account-buttons">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Next
          </button>
        </div>
      </AccountDialog>
    );
  }

  return (
    <AccountDialog
      key="code"
      title="Enter code"
      close={close}
      onSubmit={() => {
        if (code.length !== 6) {
          setProblem(messageOf('invalid_code'));
          field.current?.focus();
        } else void run(() => finishSignIn(email, code), close);
      }}
    >
      <label className="account-field">
        <span>Code sent to {email.trim()}</span>
        <input
          ref={field}
          className="account-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          spellCheck={false}
          value={code}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          // A code pasted with spaces or a dash in it ("123 456") is still its six digits.
          onChange={(e) => setCode(e.currentTarget.value.replaceAll(/\D/g, '').slice(0, 6))}
        />
      </label>
      {error}
      <button
        type="button"
        className="account-link"
        disabled={busy}
        onClick={() => void sendCode()}
      >
        Send a new code
      </button>
      <div className="account-buttons">
        <button
          type="button"
          onClick={() => {
            setProblem(undefined);
            setStep('email');
          }}
        >
          Back
        </button>
        <button type="submit" className="primary" disabled={busy}>
          Sign in
        </button>
      </div>
    </AccountDialog>
  );
}

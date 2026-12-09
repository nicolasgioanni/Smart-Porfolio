import type { ReactNode } from "react";

type EmailCodeStepProps = {
  code: string;
  error: string;
  heading: ReactNode;
  locked: boolean;
  notice: string;
  onBack: () => void;
  onCodeChange: (value: string) => void;
  onResend: () => void;
  onVerify: () => void;
  resendSeconds: number;
  status: "idle" | "sending" | "verifying";
};

export function EmailCodeStep({ code, error, heading, locked, notice, onBack, onCodeChange, onResend, onVerify, resendSeconds, status }: EmailCodeStepProps) {
  return (
    <div className="contact-step" data-step="3">
      {heading}
      <p aria-live="polite" className="contact-code-notice" role="status">{notice}</p>
      <div className="contact-field">
        <div className="contact-field__label-row">
          <label htmlFor="contact-email-code">Verification code <span aria-hidden="true">*</span></label>
          {error ? <span className="contact-field__error" id="contact-email-code-error" role="alert">{error}</span> : null}
        </div>
        <input
          aria-describedby={error ? "contact-email-code-error" : "contact-email-code-help"}
          aria-invalid={error ? "true" : undefined}
          autoComplete="one-time-code"
          id="contact-email-code"
          inputMode="numeric"
          name="emailCode"
          onChange={(event) => onCodeChange(event.target.value)}
          required
          type="text"
          value={code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code}
        />
        <p className="contact-field__meta" id="contact-email-code-help">Enter or paste the 8-digit code from your email.</p>
      </div>
      {resendSeconds > 0 ? <p>You can request another code in {resendSeconds} seconds.</p> : null}
      <div className="contact-step__actions">
        <button className="contact-action contact-action--secondary glass-button glass-button--secondary hover-base-1" disabled={locked || status !== "idle"} onClick={onBack} type="button">Back</button>
        <button className="contact-action contact-action--secondary glass-button glass-button--secondary hover-base-1" disabled={status !== "idle" || resendSeconds > 0} onClick={onResend} type="button">{status === "sending" ? "Sending code..." : "Resend code"}</button>
        <button className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid" disabled={status !== "idle"} onClick={onVerify} type="button">{status === "verifying" ? "Verifying..." : "Verify code"}</button>
      </div>
    </div>
  );
}

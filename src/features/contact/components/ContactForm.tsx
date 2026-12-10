"use client";

import { useEffect, useRef, useState } from "react";
import { GlassSurface } from "@/components/glass/GlassSurface";
import { SmartLink } from "@/components/navigation/SmartLink";
import { contactFieldLimits, hasFieldErrors, initialContactDraft, validateDetailsStep, validateEmailField, validateNameStep, type ContactDraft, type ContactField, type ContactFieldErrors } from "@/features/contact/components/contactFormValidation";
import { ContactNotifications } from "./ContactNotifications";
import { EmailCodeStep } from "./EmailCodeStep";
import { useEmailCodeCooldown } from "./useEmailCodeCooldown";
import { useContactNotifications } from "./useContactNotifications";
import { TurnstileWidget, type TurnstileStatus } from "@/features/contact/components/TurnstileWidget";
import { useContactStepTransition } from "./useContactStepTransition";
import { requestContactApi } from "./contactRequest";
import { normalizeContactMultilineText } from "@/lib/contact/validation";
import { siteRoutes } from "@/lib/routing/siteRoutes";

type ContactStep = 1 | 2 | 3 | 4 | 5;
type ContactView = "verification" | "form";
type ConsentField = "contact" | "legal";
type SubmissionStatus = "idle" | "submitting";
type VerificationGateStatus = "waiting" | "verifying" | "verified" | "failed";

const initialConsents: Record<ConsentField, boolean> = {
  contact: false,
  legal: false
};

const verificationAutoAdvanceDelayMs = 500;
const emailCodeLifetimeMs = 10 * 60 * 1000;
// These exceed the server's bounded work so a normal, permitted request is
// not aborted by the browser while the Function is still completing it.
const VERIFY_API_TIMEOUT_MS = 30_000;
const DELIVERY_API_TIMEOUT_MS = 45_000;

function retryAfterCopy(value: string | null): string {
  if (!value) return "Try again after the 24-hour limit resets.";

  const numericSeconds = Number(value);
  const seconds = Number.isFinite(numericSeconds) ? numericSeconds : (Date.parse(value) - Date.now()) / 1000;
  if (!Number.isFinite(seconds) || seconds <= 0) return "Try again after the 24-hour limit resets.";

  if (seconds < 3600) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return `Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  if (seconds < 86400) {
    const hours = Math.ceil(seconds / 3600);
    return `Try again in about ${hours} hour${hours === 1 ? "" : "s"}.`;
  }

  const days = Math.ceil(seconds / 86400);
  return `Try again in about ${days} day${days === 1 ? "" : "s"}.`;
}

function createSubmissionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const value = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }

  throw new Error("Secure random identifiers are unavailable in this browser.");
}

function emailStepActionLabel(sending: boolean, email: string, verifiedEmail: string, cooldown: boolean, outstandingEmail?: string): string {
  if (sending) return "Sending code...";
  const address = email.trim();
  if (verifiedEmail && verifiedEmail === address) return "Continue";
  if (outstandingEmail === address) return "Enter code";
  if (cooldown) return "View verification status";
  return "Send verification code";
}

function fieldId(field: ContactField): string {
  return `contact-${field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function firstInvalidField(errors: ContactFieldErrors, fields: ContactField[]): ContactField | undefined {
  return fields.find((field) => Boolean(errors[field]));
}

function focusField(field: ContactField | undefined) {
  if (!field) return;
  const focus = () => document.getElementById(fieldId(field))?.focus();
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(focus);
  } else {
    window.setTimeout(focus, 0);
  }
}

type FieldLabelProps = {
  error?: string;
  errorId: string;
  htmlFor: string;
  label: string;
  optional?: boolean;
};

function FieldLabel({ error, errorId, htmlFor, label, optional = false }: FieldLabelProps) {
  return (
    <div className="contact-field__label-row">
      <label htmlFor={htmlFor}>
        {label} {!optional ? <span aria-hidden="true">*</span> : null}
        {optional ? <span className="contact-field__optional">Optional</span> : null}
      </label>
      {error ? (
        <span className="contact-field__error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function StepHeading({
  description,
  status,
  statusTone,
  step,
  title
}: {
  description: string;
  status?: string;
  statusTone?: "error" | "success";
  step: ContactStep;
  title: string;
}) {
  return (
    <header className="contact-step__heading">
      <div className="contact-step__counter-row">
        <p className="contact-step__counter">Step {step} of 5</p>
        {status ? (
          <p
            aria-atomic="true"
            aria-live="polite"
            className="contact-step__counter contact-step__counter--status"
            data-tone={statusTone}
          >
            {status}
          </p>
        ) : null}
      </div>
      <h2 tabIndex={-1}>{title}</h2>
      <p>{description}</p>
      <div
        aria-label={`Step ${step} of 5`}
        aria-valuemax={5}
        aria-valuemin={1}
        aria-valuenow={step}
        className="contact-progress"
        role="progressbar"
      >
        {[1, 2, 3, 4, 5].map((segment) => (
          <span aria-hidden="true" data-active={segment <= step ? "true" : "false"} key={segment} />
        ))}
      </div>
    </header>
  );
}

function ContactFieldInput({
  autoComplete,
  draft,
  error,
  field,
  inputMode,
  label,
  maxLength,
  onChange,
  onBlur,
  optional = false,
  type = "text"
}: {
  autoComplete: string;
  draft: ContactDraft;
  error?: string;
  field: ContactField;
  inputMode?: "email" | "tel" | "text";
  label: string;
  maxLength: number;
  onChange: (field: ContactField, value: string) => void;
  onBlur?: () => void;
  optional?: boolean;
  type?: "email" | "tel" | "text";
}) {
  const inputId = fieldId(field);
  const errorId = `${inputId}-error`;

  return (
    <div className="contact-field">
      <FieldLabel error={error} errorId={errorId} htmlFor={inputId} label={label} optional={optional} />
      <input
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error ? "true" : undefined}
        autoComplete={autoComplete}
        id={inputId}
        inputMode={inputMode}
        maxLength={maxLength}
        name={field}
        onBlur={onBlur}
        onChange={(event) => onChange(field, event.target.value)}
        required={!optional}
        type={type}
        value={draft[field]}
      />
    </div>
  );
}

export function ContactForm({ contactEmail, turnstileSiteKey }: { contactEmail: string; turnstileSiteKey: string }) {
  const [view, setView] = useState<ContactView>("verification");
  const [step, setStep] = useState<ContactStep>(1);
  const [draft, setDraft] = useState<ContactDraft>(initialContactDraft);
  const [errors, setErrors] = useState<ContactFieldErrors>({});
  const [validationShake, setValidationShake] = useState<"a" | "b">("a");
  const [consents, setConsents] = useState(initialConsents);
  const [verificationGateStatus, setVerificationGateStatus] = useState<VerificationGateStatus>("waiting");
  const [turnstileWidgetAttempt, setTurnstileWidgetAttempt] = useState(0);
  const [submissionStatus, setSubmissionStatus] = useState<SubmissionStatus>("idle");
  const [reviewLocked, setReviewLocked] = useState(false);
  const [restartRequired, setRestartRequired] = useState(false);
  const { notifications, announcement, notify, dismiss } = useContactNotifications();
  const [emailCode, setEmailCode] = useState("");
  const [emailCodeError, setEmailCodeError] = useState("");
  const [emailCodeNotice, setEmailCodeNotice] = useState("");
  const [emailCodeStatus, setEmailCodeStatus] = useState<"idle" | "sending" | "verifying">("idle");
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const resendCooldown = useEmailCodeCooldown(view === "form" && (step === 2 || step === 3));
  const [outstandingEmailCode, setOutstandingEmailCode] = useState<{ email: string; expiresAt: number }>();
  const emailRequestRef = useRef(0);
  const emailAbortControllerRef = useRef<AbortController | undefined>(undefined);
  const emailCodeStatusRef = useRef<"idle" | "sending" | "verifying">("idle");
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [submissionId, setSubmissionId] = useState("");
  const formStartedAtRef = useRef(0);
  const submissionIdRef = useRef<string | undefined>(undefined);
  const submissionStatusRef = useRef<SubmissionStatus>("idle");
  const verificationGateStatusRef = useRef<VerificationGateStatus>("waiting");
  const reviewLockedRef = useRef(false);
  const hasDeliveryAttemptRef = useRef(false);
  const frozenRequestBodyRef = useRef<string | undefined>(undefined);
  const frozenEmailRef = useRef("");
  const verificationRequestRef = useRef(0);
  const deliveryRequestRef = useRef(0);
  const verificationAbortControllerRef = useRef<AbortController | undefined>(undefined);
  const deliveryAbortControllerRef = useRef<AbortController | undefined>(undefined);
  const mountedRef = useRef(false);
  const autoAdvanceTimeoutRef = useRef<number | undefined>(undefined);
  const verifiedDestinationStepRef = useRef<ContactStep>(1);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const stepHeadingRef = useRef<HTMLDivElement>(null);
  const previousLocationRef = useRef(`${view}:${step}`);
  const { frameRef: stepFrameRef, transitionToStep } = useContactStepTransition({
    active: view === "form" && !submittedEmail,
    onStepChange: setStep,
    step,
    view
  });
  const mailtoHref = `mailto:${contactEmail}?subject=Portfolio%20Contact`;
  const acceptedConsentCount = Object.values(consents).filter(Boolean).length;
  const allConsentsAccepted = Object.values(consents).every(Boolean);
  const isHumanVerified = verificationGateStatus === "verified";
  const isSubmissionBusy = submissionStatus !== "idle";

  function abortInFlightRequests() {
    verificationAbortControllerRef.current?.abort();
    deliveryAbortControllerRef.current?.abort();
    emailAbortControllerRef.current?.abort();
  }

  useEffect(() => {
    mountedRef.current = true;
    try {
      const nextSubmissionId = createSubmissionId();
      submissionIdRef.current = nextSubmissionId;
      setSubmissionId(nextSubmissionId);
    } catch {
      notify("Secure verification is unavailable in this browser. Please use the email link below.");
    }

    return () => {
      mountedRef.current = false;
      verificationRequestRef.current += 1;
      deliveryRequestRef.current += 1;
      emailRequestRef.current += 1;
      abortInFlightRequests();
      if (autoAdvanceTimeoutRef.current !== undefined) {
        window.clearTimeout(autoAdvanceTimeoutRef.current);
      }
    };
  }, [notify]);

  useEffect(() => {
    if (!outstandingEmailCode) return;
    const timeout = window.setTimeout(() => setOutstandingEmailCode(undefined), Math.max(0, outstandingEmailCode.expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [outstandingEmailCode]);

  useEffect(() => {
    const location = `${view}:${step}`;
    if (previousLocationRef.current === location) return;
    previousLocationRef.current = location;
    if (view === "form") stepHeadingRef.current?.querySelector<HTMLElement>("h2")?.focus();
  }, [step, view]);

  useEffect(() => {
    if (submittedEmail) successHeadingRef.current?.focus();
  }, [submittedEmail]);

  function setSubmissionPhase(status: SubmissionStatus) {
    submissionStatusRef.current = status;
    setSubmissionStatus(status);
  }

  function setVerificationPhase(status: VerificationGateStatus) {
    verificationGateStatusRef.current = status;
    setVerificationGateStatus(status);
  }

  function clearAutoAdvance() {
    if (autoAdvanceTimeoutRef.current === undefined) return;
    window.clearTimeout(autoAdvanceTimeoutRef.current);
    autoAdvanceTimeoutRef.current = undefined;
  }

  function setReviewLock(locked: boolean) {
    reviewLockedRef.current = locked;
    setReviewLocked(locked);
  }

  function unlockReviewedPayload() {
    frozenRequestBodyRef.current = undefined;
    frozenEmailRef.current = "";
    hasDeliveryAttemptRef.current = false;
    setRestartRequired(false);
    setReviewLock(false);
  }

  function focusGateHeading() {
    const focus = () => stepHeadingRef.current?.querySelector<HTMLElement>("h2")?.focus();
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(focus);
    } else {
      window.setTimeout(focus, 0);
    }
  }

  function failVerification(message: string) {
    verificationRequestRef.current += 1;
    clearAutoAdvance();
    setVerificationPhase("failed");
    notify(message);
  }

  function retryVerification() {
    verificationRequestRef.current += 1;
    clearAutoAdvance();
    setVerificationPhase("waiting");
    setTurnstileWidgetAttempt((current) => current + 1);
    focusGateHeading();
  }

  function handleTurnstileStatusChange(status: TurnstileStatus) {
    if (verificationGateStatusRef.current !== "waiting") return;
    if (status === "expired") notify("The security check expired. Run a fresh check to continue.");
    if (status === "error") notify("The security check could not run. Try it again or email me directly.");
    if (status === "unavailable") notify("Secure verification is temporarily unavailable. Refresh the page or email me directly.");
  }

  async function handleTurnstileTokenChange(token: string) {
    if (!token || verificationGateStatusRef.current !== "waiting" || !submissionIdRef.current) return;

    const requestId = verificationRequestRef.current + 1;
    verificationRequestRef.current = requestId;
    setVerificationPhase("verifying");

    try {
      const { response, result } = await requestContactApi(
        "/api/contact/verify",
        JSON.stringify({
          submissionId: submissionIdRef.current,
          turnstileToken: token
        }),
        verificationAbortControllerRef,
        VERIFY_API_TIMEOUT_MS
      );

      if (!mountedRef.current || verificationRequestRef.current !== requestId) return;
      if (!response?.ok || result?.ok !== true) {
        failVerification(
          result?.error === "verification_failed"
            ? "The security check was invalid or expired. Run a fresh check to continue."
            : "Secure verification is temporarily unavailable. Try again or email me directly."
        );
        return;
      }

      setVerificationPhase("verified");
      clearAutoAdvance();
      autoAdvanceTimeoutRef.current = window.setTimeout(() => {
        autoAdvanceTimeoutRef.current = undefined;
        continueAfterVerification();
      }, verificationAutoAdvanceDelayMs);
    } catch {
      if (!mountedRef.current || verificationRequestRef.current !== requestId) return;
      failVerification("Secure verification is temporarily unavailable. Try again or email me directly.");
    }
  }

  function updateDraft(field: ContactField | "website", value: string) {
    if (reviewLockedRef.current) return;
    if (field === "email" && value !== draft.email) {
      emailRequestRef.current += 1;
      setOutstandingEmailCode(undefined);
      emailAbortControllerRef.current?.abort();
      emailCodeStatusRef.current = "idle";
      setEmailCodeStatus("idle");
      setVerifiedEmail("");
      setEmailCode("");
      setEmailCodeError("");
      setEmailCodeNotice("");
      resendCooldown.reset();
    }
    const nextDraft = { ...draft, [field]: value };
    setDraft(nextDraft);

    if (!(field in errors)) return;
    const nextErrors =
      field === "firstName" || field === "lastName" ? validateNameStep(nextDraft) : validateDetailsStep(nextDraft);
    setErrors((current) => ({ ...current, [field]: nextErrors[field as ContactField] }));
  }

  function replayValidationShake() {
    setValidationShake((current) => (current === "a" ? "b" : "a"));
  }

  function validateEmailOnBlur() {
    if (reviewLockedRef.current) return;
    const emailError = validateEmailField(draft.email);
    setErrors((current) => ({ ...current, email: emailError }));
    if (emailError) replayValidationShake();
  }

  function continueAfterVerification() {
    if (verificationGateStatusRef.current !== "verified") return;
    clearAutoAdvance();
    if (formStartedAtRef.current === 0) {
      formStartedAtRef.current = Date.now();
    }
    setStep(verifiedDestinationStepRef.current);
    setView("form");
  }

  function goToDetailsStep() {
    const nextErrors = validateNameStep(draft);
    setErrors(nextErrors);
    if (hasFieldErrors(nextErrors)) {
      replayValidationShake();
      focusField(firstInvalidField(nextErrors, ["firstName", "lastName"]));
      return;
    }

    transitionToStep(2);
  }

  function setEmailPhase(status: "idle" | "sending" | "verifying") {
    emailCodeStatusRef.current = status;
    setEmailCodeStatus(status);
  }

  async function requestEmailCode(operation: "send_email_code" | "verify_email_code") {
    if (emailCodeStatusRef.current !== "idle" || !submissionIdRef.current) return;
    if (operation === "send_email_code" && resendCooldown.isActive()) return;
    const email = reviewLockedRef.current ? frozenEmailRef.current : draft.email.trim();
    if (operation === "verify_email_code" && !/^[0-9]{8}$/.test(emailCode)) {
      setEmailCodeError("Enter the 8-digit code from your email.");
      document.getElementById("contact-email-code")?.focus();
      return;
    }
    const requestStartedAt = Date.now();
    const requestId = ++emailRequestRef.current;
    setEmailCodeError("");
    setEmailPhase(operation === "send_email_code" ? "sending" : "verifying");
    const body = operation === "send_email_code"
      ? { operation, submissionId: submissionIdRef.current, email }
      : { operation, submissionId: submissionIdRef.current, email, code: emailCode };
    const { response, result } = await requestContactApi(
      "/api/contact/verify", JSON.stringify(body), emailAbortControllerRef, VERIFY_API_TIMEOUT_MS
    );
    if (!mountedRef.current || emailRequestRef.current !== requestId) return;
    setEmailPhase("idle");
    if (operation === "send_email_code" && (response?.ok || result?.error === "rate_limited")) {
      resendCooldown.start(response?.headers.get("Retry-After") ?? null);
    }
    if (!response?.ok || result?.ok !== true) {
      if (result?.error === "verification_required") {
        returnToVerification("Your security check expired. Complete a fresh check to continue.", reviewLockedRef.current ? 3 : 2, reviewLockedRef.current);
      } else if (result?.error === "invalid_email_code") {
        setEmailCodeError("That code is invalid or expired. Check it or request a new code.");
        document.getElementById("contact-email-code")?.focus();
      } else if (result?.error === "rate_limited") {
        if (operation === "send_email_code") {
          if (!outstandingEmailCode) setEmailCodeNotice("A new code could not be sent yet. If you already received a code, enter it below.");
          transitionToStep(3);
        }
        notify(`Too many verification requests. ${retryAfterCopy(response?.headers.get("Retry-After") ?? null)}`);
      } else if (result?.error === "invalid_email") {
        notify("We couldn’t confirm that this email address can receive messages. Check the address or email me directly.");
      } else if (operation === "send_email_code" && response?.status === 503 && result?.error === "email_validation_unavailable") {
        notify("Email validation is temporarily unavailable. No code was sent. Please try again shortly or email me directly.");
      } else if (operation === "send_email_code" && response?.status === 503 && result?.error === "service_unavailable") {
        notify("Email verification is temporarily unavailable. No code was sent. Please try again shortly or email me directly.");
      } else if (operation === "send_email_code" && response?.status === 400 && result?.error === "invalid_request") {
        notify("We couldn’t accept these details. Check your email address and try again, or email me directly.");
      } else {
        if (operation === "send_email_code") {
          setOutstandingEmailCode({ email, expiresAt: requestStartedAt + emailCodeLifetimeMs });
          transitionToStep(3);
          setEmailCodeNotice("We could not confirm whether the code was sent. If it arrives, enter it below, or request another code.");
        }
        notify("Email verification is temporarily unavailable. Please try again or email me directly.");
      }
      return;
    }
    if (operation === "send_email_code") {
      setOutstandingEmailCode({ email, expiresAt: requestStartedAt + emailCodeLifetimeMs });
      setVerifiedEmail("");
      setEmailCode("");
      transitionToStep(3);
      setEmailCodeNotice("A verification code was sent.");
    } else {
      setOutstandingEmailCode(undefined);
      setVerifiedEmail(email);
      setEmailCode("");
      transitionToStep(reviewLockedRef.current ? 5 : 4);
    }
  }

  function goToEmailCodeStep() {
    const { email, phone } = validateDetailsStep(draft);
    const nextErrors = { email, phone };
    setErrors(nextErrors);
    if (hasFieldErrors(nextErrors)) {
      replayValidationShake();
      focusField(firstInvalidField(nextErrors, ["email", "phone"]));
      return;
    }
    if (verifiedEmail === draft.email.trim()) {
      transitionToStep(4);
      return;
    }
    const challenge = outstandingEmailCode;
    if (challenge?.email === draft.email.trim() && challenge.expiresAt > Date.now()) {
      transitionToStep(3);
      return;
    }
    setOutstandingEmailCode(undefined);
    if (resendCooldown.isActive()) {
      transitionToStep(3);
      return;
    }
    void requestEmailCode("send_email_code");
  }

  function goToReviewStep() {
    const { message } = validateDetailsStep(draft);
    setErrors({ message });
    if (message) {
      replayValidationShake();
      focusField("message");
      return;
    }
    transitionToStep(5);
  }

  function updateConsent(field: ConsentField, checked: boolean) {
    if (reviewLockedRef.current) return;
    setConsents((current) => ({ ...current, [field]: checked }));
  }

  function toggleConsentFromCard(field: ConsentField, target: EventTarget) {
    if (reviewLockedRef.current) return;
    if (target instanceof HTMLElement && target.closest("a, input, label")) return;
    updateConsent(field, !consents[field]);
  }

  function returnToVerification(message: string, destination: ContactStep = 5, lock = true) {
    verificationRequestRef.current += 1;
    clearAutoAdvance();
    setVerificationPhase("waiting");
    setTurnstileWidgetAttempt((current) => current + 1);
    setSubmissionPhase("idle");
    setReviewLock(lock);
    setRestartRequired(false);
    verifiedDestinationStepRef.current = destination;
    notify(message);
    setView("verification");
  }

  function restartExpiredRequest() {
    let nextSubmissionId: string;
    try {
      nextSubmissionId = createSubmissionId();
    } catch {
      notify("Secure verification is unavailable in this browser. Please use the email link below.");
      return;
    }

    verificationRequestRef.current += 1;
    clearAutoAdvance();
    submissionIdRef.current = nextSubmissionId;
    setSubmissionId(nextSubmissionId);
    formStartedAtRef.current = 0;
    frozenRequestBodyRef.current = undefined;
    frozenEmailRef.current = "";
    hasDeliveryAttemptRef.current = false;
    verifiedDestinationStepRef.current = 2;
    setVerifiedEmail("");
    setEmailCode("");
    setEmailCodeError("");
    setEmailCodeNotice("");
    resendCooldown.reset();
    setOutstandingEmailCode(undefined);
    setSubmissionPhase("idle");
    setReviewLock(false);
    setRestartRequired(false);
    setVerificationPhase("waiting");
    setTurnstileWidgetAttempt((current) => current + 1);
    setView("verification");
    focusGateHeading();
  }

  function handlePreDeliveryFailure(
    message: string,
    lockedMessage: string,
    wasPayloadPreviouslyAttempted: boolean,
    returnToEmail = false
  ) {
    setSubmissionPhase("idle");
    if (wasPayloadPreviouslyAttempted) {
      setReviewLock(true);
      notify(lockedMessage);
      return;
    }

    unlockReviewedPayload();
    notify(message);
    if (returnToEmail) transitionToStep(2);
  }

  function beginAnotherRequest() {
    let nextSubmissionId: string;
    try {
      nextSubmissionId = createSubmissionId();
    } catch {
      notify("Secure verification is unavailable in this browser. Please use the email link below.");
      return;
    }

    submissionIdRef.current = nextSubmissionId;
    setSubmissionId(nextSubmissionId);
    formStartedAtRef.current = 0;
    setSubmittedEmail("");
    setOutstandingEmailCode(undefined);
    resendCooldown.reset();
    setVerifiedEmail("");
    setEmailCode("");
    setVerificationPhase("waiting");
    setTurnstileWidgetAttempt((current) => current + 1);
    setRestartRequired(false);
    verifiedDestinationStepRef.current = 1;
    setView("verification");
    setStep(1);
    focusGateHeading();
  }

  function resetAfterSuccess(email: string) {
    verificationRequestRef.current += 1;
    clearAutoAdvance();
    setSubmittedEmail(email);
    notify(
      `Form submitted successfully. I’ll get back to you as soon as I can. A confirmation email is on its way to ${email}.`,
      "success"
    );
    setDraft(initialContactDraft);
    setOutstandingEmailCode(undefined);
    resendCooldown.reset();
    setVerifiedEmail("");
    setEmailCode("");
    setConsents(initialConsents);
    setErrors({});
    submissionIdRef.current = undefined;
    setSubmissionId("");
    frozenRequestBodyRef.current = undefined;
    frozenEmailRef.current = "";
    hasDeliveryAttemptRef.current = false;
    setVerificationPhase("waiting");
    setTurnstileWidgetAttempt((current) => current + 1);
    setSubmissionPhase("idle");
    setReviewLock(false);
    setRestartRequired(false);
    formStartedAtRef.current = 0;
    verifiedDestinationStepRef.current = 1;
    setView("verification");
    setStep(1);
  }

  function freezeReviewedPayload(): boolean {
    if (frozenRequestBodyRef.current) return true;
    if (!submissionIdRef.current) {
      notify("Secure verification is not ready. Please wait a moment or use the email link below.");
      return false;
    }

    frozenEmailRef.current = draft.email.trim();
    frozenRequestBodyRef.current = JSON.stringify({
      submissionId: submissionIdRef.current,
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      email: frozenEmailRef.current,
      phone: draft.phone.trim(),
      message: normalizeContactMultilineText(draft.message),
      contactConsent: consents.contact,
      legalConsent: consents.legal,
      startedAt: formStartedAtRef.current,
      website: draft.website
    });
    setReviewLock(true);
    return true;
  }

  async function deliverRequest() {
    const requestBody = frozenRequestBodyRef.current;
    if (!requestBody) {
      setSubmissionPhase("idle");
      notify("Your reviewed request is unavailable. Review the form and try again.");
      unlockReviewedPayload();
      return;
    }

    const wasPayloadPreviouslyAttempted = hasDeliveryAttemptRef.current;
    hasDeliveryAttemptRef.current = true;
    setReviewLock(true);
    setSubmissionPhase("submitting");
    const requestId = deliveryRequestRef.current + 1;
    deliveryRequestRef.current = requestId;

    try {
      const { response, result } = await requestContactApi(
        "/api/contact",
        requestBody,
        deliveryAbortControllerRef,
        DELIVERY_API_TIMEOUT_MS
      );
      if (!mountedRef.current || deliveryRequestRef.current !== requestId) return;

      if (!response?.ok || result?.ok !== true) {
        if (result?.error === "verification_required") {
          returnToVerification(
            "Your secure verification session expired. Complete a fresh check to continue. Your reviewed details remain locked for a safe retry."
          );
          return;
        }

        if (result?.error === "email_verification_required") {
          setSubmissionPhase("idle");
          setVerifiedEmail("");
          setEmailCode("");
          setEmailCodeNotice("");
          setReviewLock(true);
          transitionToStep(3);
          notify("Your email verification expired. Request a new code to continue your locked request.");
          return;
        }

        if (result?.error === "request_expired") {
          setSubmissionPhase("idle");
          setReviewLock(true);
          setRestartRequired(true);
          notify(
            wasPayloadPreviouslyAttempted
              ? "This locked request has expired and can no longer be safely retried. It may already have been partially delivered. Start a fresh secured request only if needed, or email me directly."
              : "This request expired before delivery. Start a fresh secured request to keep your reviewed details and try again."
          );
          return;
        }

        if (result?.error === "invalid_email") {
          handlePreDeliveryFailure(
            "We couldn’t confirm that this email domain can receive messages. Check the address for typos or enter another email address.",
            "We couldn’t revalidate this email domain. Email delivery did not restart, and your reviewed details remain locked for a safe retry. Try again or email me directly.",
            wasPayloadPreviouslyAttempted,
            true
          );
          return;
        }

        if (result?.error === "rate_limited") {
          handlePreDeliveryFailure(
            `This email address has reached the limit of 2 submissions within 24 hours. ${retryAfterCopy(response?.headers.get("Retry-After") ?? null)} You can edit the address or email me directly.`,
            `This retry is temporarily rate limited. ${retryAfterCopy(response?.headers.get("Retry-After") ?? null)} Your reviewed details remain locked for a safe retry.`,
            wasPayloadPreviouslyAttempted,
            wasPayloadPreviouslyAttempted
          );
          return;
        }

        if (result?.error === "email_validation_unavailable") {
          handlePreDeliveryFailure(
            "Email validation is temporarily unavailable. Your request was not sent. Please try again shortly or email me directly.",
            "Email validation is temporarily unavailable, so delivery did not restart. Your reviewed details remain locked for a safe retry. Please try again shortly or email me directly.",
            wasPayloadPreviouslyAttempted
          );
          return;
        }

        if (result?.error === "service_unavailable") {
          handlePreDeliveryFailure(
            "The contact service is temporarily unavailable. Your request was not sent. Please try again shortly or email me directly.",
            "The contact service is temporarily unavailable, so delivery did not restart. Your reviewed details remain locked for a safe retry. Please try again shortly or email me directly.",
            true
          );
          return;
        }

        setSubmissionPhase("idle");
        notify(
          "We could not confirm the delivery status. Your verification remains complete, and your reviewed details are locked for a safe retry. Try again, or email me directly."
        );
        return;
      }

      resetAfterSuccess(frozenEmailRef.current);
    } catch {
      if (!mountedRef.current || deliveryRequestRef.current !== requestId) return;
      setSubmissionPhase("idle");
      notify(
        "We could not confirm the delivery status. Your verification remains complete, and your reviewed details are locked for a safe retry. Check your connection and try again, or email me directly."
      );
    }
  }

  async function submitRequest() {
    if (restartRequired || !allConsentsAccepted || submissionStatusRef.current !== "idle") return;

    const nameErrors = validateNameStep(draft);
    const detailErrors = validateDetailsStep(draft);
    const nextErrors = { ...nameErrors, ...detailErrors };
    if (hasFieldErrors(nextErrors)) {
      setErrors(nextErrors);
      transitionToStep(hasFieldErrors(nameErrors) ? 1 : (detailErrors.email || detailErrors.phone ? 2 : 4));
      return;
    }

    if (verifiedEmail !== draft.email.trim()) {
      transitionToStep(2);
      return;
    }

    if (!freezeReviewedPayload()) return;

    if (!isHumanVerified) {
      returnToVerification(
        "Your secure verification session is unavailable. Complete a fresh check; your reviewed details remain locked."
      );
      return;
    }

    await deliverRequest();
  }

  return (
    <GlassSurface as="section" className="contact-wizard" variant="strong">
      <ContactNotifications
        notifications={notifications}
        announcement={announcement}
        onDismiss={dismiss}
        onRestoreFocus={() => (successHeadingRef.current ?? stepHeadingRef.current?.querySelector<HTMLElement>("h2"))?.focus({ preventScroll: true })}
      />
      {submittedEmail ? (
        <div className="contact-success">
          <header className="contact-step__heading">
            <p className="contact-step__counter">Request complete</p>
            <svg aria-hidden="true" className="contact-success__check" viewBox="0 0 48 48"><circle cx="24" cy="24" r="22" /><path d="m14 24 7 7 13-14" /></svg>
            <h2 ref={successHeadingRef} tabIndex={-1}>Thanks for reaching out</h2>
            <p>Your request has been submitted. You can start a separate request whenever you are ready.</p>
          </header>
          <div className="contact-step__actions contact-step__actions--end">
            <button
              className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid"
              onClick={beginAnotherRequest}
              type="button"
            >
              Send another message
            </button>
          </div>
          <p className="contact-email-fallback">
            Need another option? <SmartLink href={mailtoHref}>Email {contactEmail}</SmartLink>
          </p>
        </div>
      ) : (
        <form
          aria-busy={isSubmissionBusy || verificationGateStatus === "verifying" || emailCodeStatus !== "idle"}
          className="contact-form"
          data-validation-shake={validationShake}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (view === "verification") {
              continueAfterVerification();
              return;
            }
            if (step === 1) goToDetailsStep();
            if (step === 2) goToEmailCodeStep();
            if (step === 3) void requestEmailCode("verify_email_code");
            if (step === 4) goToReviewStep();
            if (step === 5) void submitRequest();
          }}
        >
        <div ref={stepHeadingRef}>
          {view === "verification" ? (
            <div className="contact-step contact-verification-gate" data-step="verification">
              <header className="contact-step__heading">
                <p className="contact-step__counter">Secure contact form</p>
                <h2 tabIndex={-1}>Verify before continuing</h2>
                <p>Complete the security check to open the contact form.</p>
              </header>

              <div className="contact-verification-well">
                <div className="contact-verification-slot">
                  {submissionId &&
                  (verificationGateStatus === "waiting" ||
                    verificationGateStatus === "verifying" ||
                    verificationGateStatus === "verified") ? (
                    <TurnstileWidget
                      cData={submissionId}
                      key={turnstileWidgetAttempt}
                      onStatusChange={handleTurnstileStatusChange}
                      onTokenChange={handleTurnstileTokenChange}
                      serverVerified={verificationGateStatus === "verified"}
                      siteKey={turnstileSiteKey}
                    />
                  ) : (
                    <p className="contact-verification-placeholder" aria-hidden="true">
                      {verificationGateStatus === "verified"
                        ? "Security check complete"
                        : verificationGateStatus === "failed" ? "Ready for a fresh security check" : "Preparing security check"}
                    </p>
                  )}
                </div>
              </div>

              <p
                aria-atomic="true"
                aria-live="polite"
                className="contact-gate-status"
                data-status={verificationGateStatus}
                id="contact-verification-result"
                role="status"
              >
                {verificationGateStatus === "verified"
                  ? "Security check complete. Continuing to your contact details."
                  : verificationGateStatus === "verifying"
                    ? "Confirming the security check with the server."
                    : verificationGateStatus === "failed"
                      ? "A fresh security check is required before the form can open."
                      : "The form remains locked until verification is confirmed."}
              </p>

              <div className="contact-step__actions">
                {verificationGateStatus === "failed" ? (
                  <button
                    className="contact-action contact-action--secondary glass-button glass-button--secondary hover-base-1"
                    onClick={retryVerification}
                    type="button"
                  >
                    Try security check again
                  </button>
                ) : (
                  <span className="contact-verification-action-reserve" aria-hidden="true" />
                )}
                <button
                  aria-describedby="contact-verification-result"
                  className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid"
                  disabled={!isHumanVerified}
                  onClick={continueAfterVerification}
                  type="button"
                >
                  Continue
                </button>
              </div>
            </div>
          ) : null}

          {view === "form" ? (
            <div
              className="contact-step-frame"
              ref={stepFrameRef}
            >
          {step === 1 ? (
            <div className="contact-step" data-step="1" key="contact-step-1">
              <StepHeading description="Tell me who I will be replying to." step={1} title="Tell me your name" />
              <div className="contact-fields">
                <ContactFieldInput
                  autoComplete="given-name"
                  draft={draft}
                  error={errors.firstName}
                  field="firstName"
                  label="First name"
                  maxLength={contactFieldLimits.firstName}
                  onChange={updateDraft}
                />
                <ContactFieldInput
                  autoComplete="family-name"
                  draft={draft}
                  error={errors.lastName}
                  field="lastName"
                  label="Last name"
                  maxLength={contactFieldLimits.lastName}
                  onChange={updateDraft}
                />
              </div>
              <p className="contact-required-note">
                <span aria-hidden="true">*</span> Required
              </p>
              <div className="contact-step__actions contact-step__actions--end">
                <button
                  className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid"
                  type="submit"
                >
                  Continue
                </button>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="contact-step" data-step="2" key="contact-step-2">
              <StepHeading
                description="Email is required for your confirmation. We’ll send an 8-digit code to verify it before you continue. A phone number can help me respond more quickly."
                step={2}
                title="How can I reach you?"
              />
              <div className="contact-fields">
                <ContactFieldInput
                  autoComplete="email"
                  draft={draft}
                  error={errors.email}
                  field="email"
                  inputMode="email"
                  label="Email address"
                  maxLength={contactFieldLimits.email}
                  onChange={updateDraft}
                  onBlur={validateEmailOnBlur}
                  type="email"
                />
                <ContactFieldInput
                  autoComplete="tel"
                  draft={draft}
                  error={errors.phone}
                  field="phone"
                  inputMode="tel"
                  label="Phone number"
                  maxLength={contactFieldLimits.phone}
                  onChange={updateDraft}
                  optional
                  type="tel"
                />
              </div>
              <p className="contact-required-note">
                <span aria-hidden="true">*</span> Required
              </p>
              {resendCooldown.secondsRemaining > 0 ? <p>You can request another code in {resendCooldown.secondsRemaining} seconds.</p> : null}
              <div className="contact-step__actions">
                <button
                  className="contact-action contact-action--secondary glass-button glass-button--secondary hover-base-1"
                  disabled={emailCodeStatus !== "idle"}
                  onClick={() => transitionToStep(1)}
                  type="button"
                >
                  Back
                </button>
                <button
                  className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid"
                  disabled={emailCodeStatus !== "idle"}
                  type="submit"
                >
                  {emailStepActionLabel(emailCodeStatus === "sending", draft.email, verifiedEmail, resendCooldown.secondsRemaining > 0, outstandingEmailCode?.email)}
                </button>
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <EmailCodeStep
              code={emailCode}
              error={emailCodeError}
              heading={<StepHeading description={`Enter the 8-digit code for ${reviewLocked ? frozenEmailRef.current : draft.email.trim()}.`} step={3} title="Verify your email" />}
              locked={reviewLocked}
              notice={emailCodeNotice}
              onBack={() => transitionToStep(2)}
              onCodeChange={(value) => { setEmailCode(value.replace(/[^0-9]/g, "").slice(0, 8)); setEmailCodeError(""); }}
              onResend={() => void requestEmailCode("send_email_code")}
              onVerify={() => void requestEmailCode("verify_email_code")}
              resendSeconds={resendCooldown.secondsRemaining}
              status={emailCodeStatus}
            />
          ) : null}

          {step === 4 ? (
            <div className="contact-step" data-step="4" key="contact-step-4">
              <StepHeading description="Tell me how I can help." step={4} title="Your message" />
              <div className="contact-fields">
                <div className="contact-field">
                  <FieldLabel error={errors.message} errorId="contact-message-error" htmlFor="contact-message" label="Message" />
                  <textarea
                    aria-describedby={errors.message ? "contact-message-error" : "contact-message-help"}
                    aria-invalid={errors.message ? "true" : undefined}
                    id="contact-message"
                    maxLength={contactFieldLimits.message}
                    name="message"
                    onChange={(event) => updateDraft("message", event.target.value)}
                    required
                    rows={7}
                    value={draft.message}
                  />
                  <div className="contact-field__meta" id="contact-message-help">
                    <span>Do not include sensitive information.</span>
                    <span>
                      {draft.message.length.toLocaleString()} / {contactFieldLimits.message.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
              <p className="contact-required-note"><span aria-hidden="true">*</span> Required</p>
              <div aria-hidden="true" className="contact-honeypot">
                <label htmlFor="contact-website">Website</label>
                <input
                  autoComplete="off"
                  id="contact-website"
                  name="website"
                  onChange={(event) => updateDraft("website", event.target.value)}
                  tabIndex={-1}
                  type="text"
                  value={draft.website}
                />
              </div>
              <div className="contact-step__actions">
                <button className="contact-action contact-action--secondary glass-button glass-button--secondary hover-base-1" onClick={() => transitionToStep(2)} type="button">Back</button>
                <button className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid" onClick={goToReviewStep} type="button">Review</button>
              </div>
            </div>
          ) : null}

          {step === 5 ? (
            <div className="contact-step" data-step="5" key="contact-step-5">
              <StepHeading
                description="Review your details and confirm both acknowledgments before sending."
                status={`${acceptedConsentCount} of 2 acknowledgments checked`}
                statusTone={acceptedConsentCount === 2 ? "success" : "error"}
                step={5}
                title="Review your request"
              />
              <dl className="contact-review">
                <div>
                  <dt>Name</dt>
                  <dd>{draft.firstName.trim()} {draft.lastName.trim()}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{draft.email.trim()}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{draft.phone.trim() || "Not provided"}</dd>
                </div>
                <div className="contact-review__message">
                  <dt>Message</dt>
                  <dd>{draft.message.trim()}</dd>
                </div>
              </dl>

              <fieldset className="contact-consents">
                <legend>Required acknowledgments</legend>
                <div
                  className="contact-consent-card"
                  data-checked={consents.contact ? "true" : "false"}
                  onClick={(event) => toggleConsentFromCard("contact", event.target)}
                >
                  <input
                    aria-labelledby="contact-consent-label"
                    checked={consents.contact}
                    disabled={reviewLocked}
                    id="contact-consent"
                    name="contactConsent"
                    onChange={(event) => updateConsent("contact", event.target.checked)}
                    required
                    type="checkbox"
                  />
                  <span id="contact-consent-label">
                    I agree to the{" "}
                    <SmartLink href={siteRoutes.contactTerms} onClick={(event) => event.stopPropagation()} target="_blank">
                      Contact &amp; Communication Terms<span className="visually-hidden"> (opens in a new tab)</span>
                    </SmartLink>{" "}
                    for email confirmations and replies, plus manual calls/texts if I provide a number. Carrier charges may
                    apply. No marketing.
                  </span>
                </div>
                <div
                  className="contact-consent-card"
                  data-checked={consents.legal ? "true" : "false"}
                  onClick={(event) => toggleConsentFromCard("legal", event.target)}
                >
                  <input
                    aria-labelledby="legal-consent-label"
                    checked={consents.legal}
                    disabled={reviewLocked}
                    id="legal-consent"
                    name="legalConsent"
                    onChange={(event) => updateConsent("legal", event.target.checked)}
                    required
                    type="checkbox"
                  />
                  <span id="legal-consent-label">
                    I acknowledge the{" "}
                    <SmartLink href="/terms" onClick={(event) => event.stopPropagation()} target="_blank">Site Terms &amp; Accuracy Notice</SmartLink>{" "}
                    and{" "}
                    <SmartLink href="/privacy" onClick={(event) => event.stopPropagation()} target="_blank">Privacy Notice</SmartLink>,{" "}
                    and confirm this is a legitimate inquiry without spam, harmful content, credentials, or unnecessary
                    sensitive information.
                  </span>
                </div>
              </fieldset>

              <p className="contact-review__fine-print">
                Legitimate inquiries only. Do not include sensitive information. Sending confirms both acknowledgments.
              </p>
              {submissionStatus === "submitting" ? (
                <p aria-live="polite" className="contact-submit-status" role="status">
                  Sending your locked request...
                </p>
              ) : null}
              <div className="contact-step__actions">
                <button
                  className="contact-action contact-action--secondary glass-button glass-button--secondary hover-base-1"
                  disabled={isSubmissionBusy || reviewLocked}
                  onClick={() => transitionToStep(4)}
                  type="button"
                >
                  Back
                </button>
                {restartRequired ? (
                  <button
                    className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid"
                    onClick={restartExpiredRequest}
                    type="button"
                  >
                    Start fresh secured request
                  </button>
                ) : (
                  <button
                    className="contact-action contact-action--primary glass-button glass-button--primary hover-base-1 hover-base-1--solid"
                    disabled={!allConsentsAccepted || !isHumanVerified || isSubmissionBusy}
                    type="submit"
                  >
                    {submissionStatus === "submitting" ? "Sending request..." : "Send request"}
                  </button>
                )}
              </div>
            </div>
          ) : null}
            </div>
          ) : null}
        </div>

        <p className="contact-email-fallback">
          Need another option?{" "}
          <SmartLink href={mailtoHref}>Email {contactEmail}</SmartLink>
        </p>
        </form>
      )}
    </GlassSurface>
  );
}

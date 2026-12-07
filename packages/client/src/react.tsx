import React, { useCallback, useState, useEffect } from 'react';
import type { TownCrierFieldSchema } from './index';

/**
 * Shared embed configuration props for {@link MidasModal}, {@link MidasEmbed}, and {@link useMidasModal}.
 */
export interface MidasCommonEmbedProps {
  /** Gong Publishable Key (`midas_pk_...`) or omit when using a Next.js same-origin proxy `endpoint`. */
  apiKey?: string;
  baseUrl?: string;
  /** Override subscription endpoint (defaults to `/api/midas/subscribe` if no `apiKey`, else MIDAS public API). */
  endpoint?: string;
  gongId?: string;
  fields?: Array<'email' | 'name' | 'company' | 'cadence' | 'developer' | string>;
  schema?: TownCrierFieldSchema[];
  tags?: string[];
  redirectUrl?: string;
  themeMode?: 'custom' | 'match-host';
  accent?: string;
  bg?: string;
  text?: string;
  buttonTextColor?: string;
  radius?: string;
  headline?: string;
  subheadline?: string;
  buttonText?: string;
  progressiveSteps?: boolean;
  showBranding?: boolean;
  showCount?: boolean;
  onSuccess?: (result: any) => void;
  onError?: (err: any) => void;
}

export interface MidasModalProps extends MidasCommonEmbedProps {
  developerToggle?: boolean;
  cadenceToggle?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  onStepChange?: (step: number) => void;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

export interface MidasEmbedProps extends MidasCommonEmbedProps {
  layout?: 'card' | 'horizontal';
  className?: string;
}

const DEFAULT_BASE_URL = 'https://midas.pyrexxai.com';

function resolveEndpoint(baseUrl?: string, endpoint?: string, apiKey?: string): string {
  if (endpoint) return endpoint;
  if (!apiKey) return '/api/midas/subscribe';
  return `${(baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '')}/api/public/town-crier/subscribe`;
}

/**
 * Imperative React hook to trigger an encapsulated Shadow-DOM MIDAS signup modal.
 */
export function useMidasModal(defaultConfig?: MidasModalProps) {
  const [isOpen, setIsOpen] = useState(false);

  const resolvedBaseUrl = (defaultConfig?.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '');

  useEffect(() => {
    if (typeof window !== 'undefined' && !(window as any).TownCrier) {
      const existing = document.querySelector('script[src*="widget.js"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = `${resolvedBaseUrl}/api/public/town-crier/widget.js`;
        script.async = true;
        document.head.appendChild(script);
      }
    }
  }, [resolvedBaseUrl]);

  const open = useCallback(
    (overrideConfig?: Partial<MidasModalProps>, anchorEl?: HTMLElement | null) => {
      const cfg = { ...defaultConfig, ...overrideConfig };
      const rawFields = [...(cfg.fields || ['email', 'name', 'cadence'])];
      if (cfg.developerToggle && !rawFields.includes('developer')) {
        rawFields.push('developer');
      }

      const targetEndpoint = resolveEndpoint(cfg.baseUrl || resolvedBaseUrl, cfg.endpoint, cfg.apiKey);

      const triggerPayload = {
        anchorEl: anchorEl || undefined,
        apiKey: cfg.apiKey,
        endpoint: targetEndpoint,
        gongId: cfg.gongId,
        fields: rawFields,
        schema: cfg.schema,
        tags: cfg.tags,
        redirectUrl: cfg.redirectUrl,
        themeMode: cfg.themeMode || 'custom',
        headline: cfg.headline,
        subheadline: cfg.subheadline,
        accent: cfg.accent,
        bg: cfg.bg,
        text: cfg.text,
        buttonTextColor: cfg.buttonTextColor,
        radius: cfg.radius,
        buttonText: cfg.buttonText,
        progressiveSteps: cfg.progressiveSteps,
        showBranding: cfg.showBranding,
        showCount: cfg.showCount,
        onOpen: cfg.onOpen,
        onStepChange: cfg.onStepChange,
        onSuccess: cfg.onSuccess,
        onError: cfg.onError,
        onClose: () => {
          setIsOpen(false);
          cfg.onClose?.();
        },
      };

      if (typeof window !== 'undefined' && (window as any).TownCrier?.openModal) {
        (window as any).TownCrier.openModal(triggerPayload);
        setIsOpen(true);
      } else {
        let attempts = 0;
        const interval = setInterval(() => {
          attempts++;
          if ((window as any).TownCrier?.openModal) {
            clearInterval(interval);
            (window as any).TownCrier.openModal(triggerPayload);
            setIsOpen(true);
          } else if (attempts > 12) {
            clearInterval(interval);
            console.error('Midas: widget.js failed to load. Check network connection or baseUrl.');
          }
        }, 150);
      }
    },
    [defaultConfig, resolvedBaseUrl]
  );

  return { open, isOpen };
}

export const useTownCrierModal = useMidasModal;

/**
 * Declarative React button that opens a Shadow-DOM isolated MIDAS newsletter signup modal.
 */
export const MidasModal: React.FC<MidasModalProps> = ({
  apiKey,
  baseUrl,
  endpoint,
  gongId,
  fields,
  schema,
  tags,
  redirectUrl,
  themeMode = 'custom',
  developerToggle = false,
  cadenceToggle = true,
  accent = '#4A2559',
  bg = '#FFFFFF',
  text = '#1F1124',
  buttonTextColor,
  radius = '20px',
  headline = 'Join our Newsletter',
  subheadline = 'Get high-signal insights delivered to your inbox.',
  buttonText = 'Subscribe',
  progressiveSteps,
  showBranding,
  showCount,
  onOpen,
  onClose,
  onStepChange,
  onSuccess,
  onError,
  className = '',
  style,
  children = 'Subscribe to Newsletter',
}) => {
  const activeFields = fields ? [...fields] : ['email', 'name'];
  if (cadenceToggle && !activeFields.includes('cadence')) activeFields.push('cadence');
  if (developerToggle && !activeFields.includes('developer')) activeFields.push('developer');

  const { open } = useMidasModal({
    apiKey,
    baseUrl,
    endpoint,
    gongId,
    fields: activeFields,
    schema,
    tags,
    redirectUrl,
    themeMode,
    headline,
    subheadline,
    accent,
    bg,
    text,
    buttonTextColor,
    radius,
    buttonText,
    progressiveSteps,
    showBranding,
    showCount,
    onOpen,
    onClose,
    onStepChange,
    onSuccess,
    onError,
  });

  return (
    <button
      type="button"
      onClick={(e) => open(undefined, e.currentTarget)}
      className={className}
      style={style}
    >
      {children}
    </button>
  );
};

export const TownCrierModal = MidasModal;

/**
 * In-page responsive Shadow-DOM inline embed component (`card` or `horizontal` layout).
 */
export const MidasEmbed: React.FC<MidasEmbedProps> = ({
  apiKey,
  baseUrl,
  endpoint,
  gongId,
  fields,
  schema,
  tags,
  redirectUrl,
  layout = 'card',
  themeMode = 'custom',
  accent = '#4A2559',
  bg = '#FFFFFF',
  text = '#1F1124',
  buttonTextColor,
  radius = '16px',
  headline = 'Join our newsletter',
  subheadline = 'Get updates in your inbox.',
  buttonText = 'Subscribe',
  progressiveSteps,
  showBranding,
  showCount,
  onSuccess,
  onError,
  className = '',
}) => {
  const hostRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const onOk = (ev: any) => onSuccess?.(ev?.detail);
    const onErr = (ev: any) => onError?.(ev?.detail);
    el.addEventListener('midas:success', onOk);
    el.addEventListener('midas:error', onErr);
    return () => {
      el.removeEventListener('midas:success', onOk);
      el.removeEventListener('midas:error', onErr);
    };
  }, [onSuccess, onError]);
  const resolvedBaseUrl = (baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '');

  useEffect(() => {
    if (typeof window !== 'undefined' && !(window as any).TownCrier) {
      const existing = document.querySelector('script[src*="widget.js"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = `${resolvedBaseUrl}/api/public/town-crier/widget.js`;
        script.async = true;
        document.head.appendChild(script);
      }
    }
  }, [resolvedBaseUrl]);

  const targetEndpoint = resolveEndpoint(resolvedBaseUrl, endpoint, apiKey);

  return (
    <div
      ref={hostRef}
      data-town-crier-embed
      data-key={apiKey || ''}
      data-endpoint={targetEndpoint}
      data-gong={gongId}
      data-fields={fields ? fields.join(',') : undefined}
      data-schema={schema ? JSON.stringify(schema) : undefined}
      data-tags={tags ? tags.join(',') : undefined}
      data-redirect-url={redirectUrl}
      data-layout={layout}
      data-theme-mode={themeMode}
      data-accent={accent}
      data-bg={bg}
      data-text={text}
      data-btn-text={buttonTextColor}
      data-radius={radius}
      data-headline={headline}
      data-subheadline={subheadline}
      data-button={buttonText}
      data-progressive-steps={progressiveSteps !== undefined ? String(progressiveSteps) : undefined}
      data-branding={showBranding === false ? 'false' : undefined}
      data-show-count={showCount ? 'true' : undefined}
      className={className}
    />
  );
};
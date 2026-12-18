import React from 'react';
import { deliveryState, DELIVERY_LABEL, DeliveryFields } from '../../lib/deliveryState';

const Tick: React.FC<{ x?: number }> = ({ x = 0 }) => <path d="M2 8.5l3.2 3.2L11 5.5" transform={`translate(${x} 0)`} fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;

/** Chat-style status for a sent message: one grey tick sent, two grey delivered, two blue opened, one red bounced. */
export const DeliveryTicks: React.FC<{ message: DeliveryFields }> = ({ message }) => {
  const state = deliveryState(message);
  if (!state) return null;
  const label = DELIVERY_LABEL[state] + (state === 'opened' ? '. Opens are estimates because some email apps hide them.' : '');
  const color = state === 'opened' ? 'text-sky-500' : state === 'bounced' || state === 'failed' || state === 'complaint' ? 'text-red-300' : 'text-thistle-300';
  const double = state === 'delivered' || state === 'opened';

  return (
    <span className="inline-flex items-center gap-1" title={label} aria-label={label} role="img">
      <svg width="20" height="16" viewBox="0 0 20 16" className={color} stroke="currentColor" aria-hidden="true">
        {state === 'pending' ? <circle cx="8" cy="8" r="5" fill="none" strokeWidth="1.6" /> : state === 'failed' ? <path d="M5 5l6 6M11 5l-6 6" fill="none" strokeWidth="1.8" strokeLinecap="round" /> : <><Tick />{double && <Tick x={5} />}</>}
      </svg>
      {(state === 'bounced' || state === 'failed' || state === 'complaint') && (
        <span className="text-[10px] font-bold text-red-300">{state === 'bounced' ? 'Bounced' : state === 'failed' ? 'Not sent' : 'Spam'}</span>
      )}
    </span>
  );
};

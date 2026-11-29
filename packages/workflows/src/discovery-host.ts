import type { DiscoveryState } from './discovery-next.js';
import type { PendingChoice } from './presentation/blueprints/choice.js';
import type { QuestionCapabilities } from './question-channel.js';

export type DiscoveryMessage = Readonly<Record<string, unknown>>;

/** A recorded workflow response and the decision, if any, to present. */
export interface DiscoveryDelivery {
  readonly message: DiscoveryMessage;
  readonly state?: DiscoveryState;
  readonly decision?: PendingChoice;
}

/** The host adapter supplies its negotiated capabilities at the product boundary. */
export interface DiscoveryRuntime {
  readonly dispatch: (message: DiscoveryMessage, capabilities: QuestionCapabilities) => DiscoveryDelivery | Promise<DiscoveryDelivery>;
}

import { ObjectType } from 'convex/values';
import { playerInputs } from './player';
import { conversationInputs } from './conversation';
import { agentInputs } from './agentInputs';
import { itemInputs } from './itemInputs';
import { votingInputs } from './voting';
import { landInputs } from './landInputs';
import { millInputs } from './millInputs';

// It's easy to hit circular dependencies with these imports,
// so assert at module scope so we hit errors when analyzing.
if (
  playerInputs === undefined
  || conversationInputs === undefined
  || agentInputs === undefined
  || itemInputs === undefined
  || votingInputs === undefined
  || landInputs === undefined
  || millInputs === undefined
) {
  throw new Error("Input map is undefined, check if there's a circular import.");
}
export const inputs = {
  ...playerInputs,
  // Inputs for the messaging layer.
  ...conversationInputs,
  // Inputs for the agent layer.
  ...agentInputs,
  // Inputs for the item layer.
  ...itemInputs,
  // Городские голосования.
  ...votingInputs,
  // Покупка земли и строительство домов.
  ...landInputs,
  // Мельница: загрузка семян, мука, кража.
  ...millInputs,
};
export type Inputs = typeof inputs;
export type InputNames = keyof Inputs;
export type InputArgs<Name extends InputNames> = ObjectType<Inputs[Name]['args']>;
export type InputReturnValue<Name extends InputNames> = ReturnType<
  Inputs[Name]['handler']
> extends Promise<infer T>
  ? T
  : never;

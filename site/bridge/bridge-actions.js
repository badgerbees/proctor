import { readActions } from "../site-actions.js";

export function registerActions(actions) {
  for (const action of readActions) {
    actions.register({ ...action, availability: "bridge", callerOrigins: ["*"] });
  }
}

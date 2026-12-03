import {isPreviousTextDuringNativeLoad} from './switch-sample.mjs';

// Native identity is event based, never a promise that loading finishes in N ms.
// Only the exact previous note during this leaf's recorded native load is allowed.
export function classifySwitchSample(sample, expected) {
 if (!sample.path || sample.editor === null) return 'not-markdown';
 if (sample.editor === expected.get(sample.path)) return 'exact';
 return isPreviousTextDuringNativeLoad(sample, expected) ? 'native-pending' : 'wrong';
}

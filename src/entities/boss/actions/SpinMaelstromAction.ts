import { SPIN_MAELSTROM_CONFIG } from '../../../config/boss/actions';
import { BaseBossMeleeAction } from './BaseBossMeleeAction';
import { FULL_BODY_EXEMPT_CLIPS } from './IBossAction';

export class SpinMaelstromAction extends BaseBossMeleeAction {
  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    super(SPIN_MAELSTROM_CONFIG, fullBodyExemptClips);
  }
}

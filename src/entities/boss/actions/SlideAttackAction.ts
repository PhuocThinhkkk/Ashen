import { SLIDE_ATTACK_COMBAT_CONFIG } from '../../../config/boss/actions';
import { BaseBossMeleeAction } from './BaseBossMeleeAction';
import { FULL_BODY_EXEMPT_CLIPS } from './IBossAction';

/**
 * State+Strategy action for the Boss Run -> Slide Attack gap-closing combo.
 */
export class SlideAttackAction extends BaseBossMeleeAction {
  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    super(SLIDE_ATTACK_COMBAT_CONFIG, fullBodyExemptClips);
  }
}

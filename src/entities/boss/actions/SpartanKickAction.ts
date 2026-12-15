import { SPARTAN_KICK_CONFIG } from '../../../config/boss/actions';
import { BaseBossMeleeAction } from './BaseBossMeleeAction';
import { FULL_BODY_EXEMPT_CLIPS } from './IBossAction';

export class SpartanKickAction extends BaseBossMeleeAction {
  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    super(SPARTAN_KICK_CONFIG, fullBodyExemptClips);
  }
}

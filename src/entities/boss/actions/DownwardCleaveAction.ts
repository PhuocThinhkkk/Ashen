import { DOWNWARD_CLEAVE_CONFIG } from '../../../config/boss/actions';
import { BaseBossMeleeAction } from './BaseBossMeleeAction';
import { FULL_BODY_EXEMPT_CLIPS } from './IBossAction';

export class DownwardCleaveAction extends BaseBossMeleeAction {
  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    super(DOWNWARD_CLEAVE_CONFIG, fullBodyExemptClips);
  }
}

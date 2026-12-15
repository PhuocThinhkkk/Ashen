import { LIGHT_SLASH_CONFIG } from '../../../config/boss/actions';
import { BaseBossMeleeAction } from './BaseBossMeleeAction';
import { FULL_BODY_EXEMPT_CLIPS } from './IBossAction';

export class LightSlashAction extends BaseBossMeleeAction {
  constructor(fullBodyExemptClips: ReadonlySet<string> = FULL_BODY_EXEMPT_CLIPS) {
    super(LIGHT_SLASH_CONFIG, fullBodyExemptClips);
  }
}

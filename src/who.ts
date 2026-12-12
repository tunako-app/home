import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { type AuthUser, Fga, TUNAKO_CONFIG, type TunakoConfig } from '@tunako/nest';

/** Who the caller is in the organization: admin or not, and which ID groups (teams) they belong to. */
@Injectable()
export class Who {
  constructor(
    private readonly fga: Fga,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  /** `admin` is a tuple on the organization, written by ID when a user's role changes. */
  async requireAdmin(user: AuthUser): Promise<void> {
    if (!(await this.fga.check(`user:${user.id}`, 'admin', `organization:${this.cfg.org}`))) {
      throw new ForbiddenException('Not an admin');
    }
  }

  isMember(userId: string): Promise<boolean> {
    return this.fga.check(`user:${userId}`, 'member', `organization:${this.cfg.org}`);
  }

  teamsOf(userId: string): Promise<string[]> {
    return this.fga.listObjects(`user:${userId}`, 'member', 'team');
  }
}

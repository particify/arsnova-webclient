import { Meta, moduleMetadata, StoryObj } from '@storybook/angular-vite';

import { AnnouncementComponent } from '@app/standalone/announcement/announcement.component';

import { Announcement } from '@app/core/models/announcement';
import { UserRole } from '@app/core/models/user-roles.enum';
import { FormattingService } from '@app/core/services/http/formatting.service';

class MockService {}

export default {
  component: AnnouncementComponent,
  title: 'Announcement',
  excludeStories: /.*Data$/,
  decorators: [
    moduleMetadata({
      imports: [AnnouncementComponent],
      providers: [
        {
          provide: FormattingService,
          useClass: MockService,
        },
      ],
    }),
  ],
} as Meta;

type Story = StoryObj<AnnouncementComponent>;

const announcement = new Announcement(
  'roomdId',
  'My awesome announcement title',
  'This is my awesome and very important announcement body.'
);
announcement.renderedBody =
  '<p>This is my awesome and very important announcement body.</p>';

export const AnnouncementOwner: Story = {
  args: {
    title: announcement.title,
    body: announcement.body,
    bodyRendered: announcement.renderedBody,
    role: UserRole.OWNER,
  },
};

export const AnnouncementParticipant: Story = {
  args: {
    title: announcement.title,
    body: announcement.body,
    bodyRendered: announcement.renderedBody,
    role: UserRole.PARTICIPANT,
    roomName: 'Awesome room',
  },
};

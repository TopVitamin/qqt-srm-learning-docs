import { HomeWorkbench } from './HomeWorkbench';
import { MySchedulePage } from './MySchedulePage';
import { WorkplaceBoardPage } from './WorkplaceBoardPage';
import { PersonalSettingsPage } from './PersonalSettingsPage';

export function WorkbenchPages({ ctx }) {
  const { pageKey } = ctx;
  if (pageKey === 'mySchedule') return <MySchedulePage ctx={ctx} />;
  if (pageKey === 'workplaceBoard') return <WorkplaceBoardPage ctx={ctx} />;
  if (pageKey === 'personalSettings') return <PersonalSettingsPage ctx={ctx} />;
  return <HomeWorkbench ctx={ctx} />;
}

export { HomeWorkbench, MySchedulePage, WorkplaceBoardPage, PersonalSettingsPage };

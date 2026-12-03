import { getSprintLaunchRequestOutcome, requestSprintLaunch } from './sprintLaunchRequest';

test('opens the shared chooser for a carried launch request', () => {
  expect(getSprintLaunchRequestOutcome({ requested: true, activeTask: null })).toEqual({
    openGuide: true,
    returnToFocus: false,
  });
});

test('returns to Focus instead of opening a chooser during an active Sprint', () => {
  expect(getSprintLaunchRequestOutcome({
    requested: true,
    activeTask: { id: 'active-sprint' },
  })).toEqual({
    openGuide: false,
    returnToFocus: true,
  });
});

test('hands a selected Commitment to the shared launcher without writing an autostart intent', () => {
  const onStartSprint = jest.fn();

  expect(requestSprintLaunch(onStartSprint, '  Prepare the brief  ')).toBe(true);

  expect(onStartSprint).toHaveBeenCalledWith('Prepare the brief');
  expect(localStorage.getItem('ultradia-autostart-sprint')).toBeNull();
});
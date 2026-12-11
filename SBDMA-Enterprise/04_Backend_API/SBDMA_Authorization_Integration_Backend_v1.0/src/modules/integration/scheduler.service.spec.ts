import { SchedulerService } from './scheduler.service';

describe('SchedulerService', () => {
  afterEach(() => {
    delete process.env.INTEGRATION_SCHEDULER_ENABLED;
  });

  it('is disabled by default and starts no timer', () => {
    delete process.env.INTEGRATION_SCHEDULER_ENABLED;
    const publisher = {
      processPending: jest.fn().mockResolvedValue({ processed: 0, notificationsCreated: 0 }),
    };
    const service = new SchedulerService(publisher as never);
    expect(service.isEnabled()).toBe(false);
    service.onModuleInit();
    expect(
      (service as unknown as { timer?: unknown }).timer,
    ).toBeUndefined();
    service.onModuleDestroy();
  });

  it('runOnce delegates to the publisher', async () => {
    const publisher = {
      processPending: jest
        .fn()
        .mockResolvedValue({ processed: 3, notificationsCreated: 1 }),
    };
    const service = new SchedulerService(publisher as never);
    await expect(service.runOnce(10)).resolves.toEqual({
      processed: 3,
      notificationsCreated: 1,
    });
    expect(publisher.processPending).toHaveBeenCalledWith(10);
  });
});

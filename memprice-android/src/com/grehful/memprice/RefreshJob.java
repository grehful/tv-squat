package com.grehful.memprice;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** 하루 두 번 쯤(12시간 주기) 네트워크가 있을 때 가격을 받아 쌓는다. 앱을 열지 않아도 일별 기록이 이어진다. */
public class RefreshJob extends JobService {
    private static final int JOB_ID = 1001;

    public static void schedule(Context ctx) {
        JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        for (JobInfo j : js.getAllPendingJobs()) if (j.getId() == JOB_ID) return;
        js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(ctx, RefreshJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(12L * 60 * 60 * 1000)
            .setPersisted(true)
            .build());
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    PriceUpdater.run(getApplicationContext());
                } catch (Throwable ignored) {
                    // 다음 주기에 다시 시도
                }
                jobFinished(params, false);
            }
        }, "price-refresh").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true; // 다음 주기에 다시
    }
}

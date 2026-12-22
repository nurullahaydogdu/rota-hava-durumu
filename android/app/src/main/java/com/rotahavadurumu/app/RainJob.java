package com.rotahavadurumu.app;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Yağmur bildiriminin arka plan işi (JobScheduler, yaklaşık 30 dakikada bir, yeniden başlatmada korunur) */
public class RainJob extends JobService {

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try {
                RainAlert.check(getApplicationContext(), false);
            } finally {
                jobFinished(params, false);
            }
        }, "rain-check").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false; // bir sonraki periyotta yeniden denenir
    }
}

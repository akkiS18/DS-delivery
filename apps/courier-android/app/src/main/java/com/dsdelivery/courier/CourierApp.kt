package com.dsdelivery.courier

import android.app.Application
import com.dsdelivery.courier.core.AlarmPlayer
import com.dsdelivery.courier.core.CourierEngine
import com.dsdelivery.courier.core.LocationTracker
import com.dsdelivery.courier.core.Notifier
import com.dsdelivery.courier.core.TrackBuffer
import com.dsdelivery.courier.data.Repository
import com.dsdelivery.courier.data.SessionStore
import com.dsdelivery.courier.service.DutyService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class CourierApp : Application() {

    lateinit var session: SessionStore private set
    lateinit var repository: Repository private set
    lateinit var alarm: AlarmPlayer private set
    lateinit var notifier: Notifier private set
    lateinit var location: LocationTracker private set
    lateinit var engine: CourierEngine private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        session = SessionStore(this)
        repository = Repository(session)
        alarm = AlarmPlayer(this)
        notifier = Notifier(this)
        location = LocationTracker(this)
        engine = CourierEngine(
            scope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
            repo = repository,
            session = session,
            location = location,
            alarm = alarm,
            notifier = notifier,
            track = TrackBuffer(filesDir),
            onSignedOut = { DutyService.stop(this) },
            onDutyForcedOff = { DutyService.stop(this) },
        )
    }

    companion object {
        lateinit var instance: CourierApp private set
    }
}

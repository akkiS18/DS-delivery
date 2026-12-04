package com.dsdelivery.courier.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.dsdelivery.courier.CourierApp
import com.dsdelivery.courier.data.ApiResult
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(onSignedIn: () -> Unit) {
    val app = CourierApp.instance
    val scope = rememberCoroutineScope()
    var phone by remember { mutableStateOf("+998") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun submit() {
        if (busy || phone.isBlank() || password.isEmpty()) return
        busy = true
        error = null
        scope.launch {
            when (val r = app.repository.login(phone, password)) {
                is ApiResult.Ok -> {
                    app.session.save(r.data.accessToken, r.data.courier)
                    password = ""
                    onSignedIn()
                }
                is ApiResult.Locked -> error = "Juda köp notöğri uriniş. ${(r.retryAfterSeconds + 59) / 60} daqiqadan keyin qayta urinib köring."
                is ApiResult.Offline -> error = "Internet yöq. Ulanişni tekşiring."
                is ApiResult.Failed -> error = when (r.code) {
                    401 -> "Telefon raqami yoki parol notöğri."
                    403 -> "Hisobingiz öçirilgan. Administrator bilan boğlaning."
                    404 -> "Kuryer xizmati hozirça öçirilgan."
                    else -> "Kirib bölmadi. Birozdan keyin qayta urinib köring."
                }
                is ApiResult.Unauthorized -> error = "Telefon raqami yoki parol notöğri."
            }
            busy = false
        }
    }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 48.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text("DS Kuryer", style = MaterialTheme.typography.titleLarge)
        Text("DS Delivery kuryerlari uçun", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.height(32.dp))
        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it.take(20) },
            label = { Text("Telefon raqami (+998...)") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Parol") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.fillMaxWidth(),
        )
        error?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(24.dp))
        Button(
            onClick = { submit() },
            enabled = !busy && phone.isNotBlank() && password.isNotEmpty(),
            modifier = Modifier.fillMaxWidth().height(56.dp),
        ) {
            if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Color.White)
            else Text("Kiriş")
        }
        Spacer(Modifier.height(16.dp))
        Text(
            "Telefon raqami va parolni administrator beradi.",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.align(Alignment.CenterHorizontally),
        )
    }
}

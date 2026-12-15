import { BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold, useFonts } from '@expo-google-fonts/barlow-condensed';
import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getSetting, onTripsChanged } from './src/db';
import { updateReminder } from './src/reminder';
import { AddTripScreen } from './src/screens/AddTrip';
import { BulkScreen } from './src/screens/Bulk';
import { ClassifyScreen } from './src/screens/Classify';
import { OnboardingScreen } from './src/screens/Onboarding';
import { ReportsScreen } from './src/screens/Reports';
import { SettingsScreen } from './src/screens/Settings';
import { TeamMapScreen } from './src/screens/TeamMap';
import { TripDetailScreen } from './src/screens/TripDetail';
import { TripsScreen } from './src/screens/Trips';
import type { Nav } from './src/screens/types';
import { ensureTracking, fillMissingLabels, finalizeStaleTrip } from './src/tracking';
import { C } from './src/theme';
import { Tab, TabBar } from './src/ui';

SplashScreen.preventAutoHideAsync().catch(() => {});

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

type Overlay = { name: 'classify' } | { name: 'bulk' } | { name: 'add' } | { name: 'trip'; id: number } | null;

export default function App() {
  const [fontsLoaded] = useFonts({
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const [onboarded, setOnboarded] = useState<boolean>(() => getSetting('onboarded', false));
  const [tab, setTab] = useState<Tab>('trips');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);

  // Housekeeping whenever the app is opened or comes back to the foreground.
  const wake = useCallback(async () => {
    finalizeStaleTrip();
    await ensureTracking();
    bump();
    await fillMissingLabels();
    bump();
    updateReminder().catch(() => {});
  }, [bump]);

  useEffect(() => {
    wake();
    const unsub = onTripsChanged(() => {
      bump();
      updateReminder().catch(() => {});
    });
    // Tapping the evening reminder opens the classify screen.
    const open = () => setOverlay({ name: 'classify' });
    const notifSub = Notifications.addNotificationResponseReceivedListener(open);
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        if (r) open();
      })
      .catch(() => {});
    const sub = AppState.addEventListener('change', (st) => st === 'active' && wake());
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        finalizeStaleTrip();
        bump();
      }
    }, 20000);
    return () => {
      unsub();
      notifSub.remove();
      sub.remove();
      clearInterval(timer);
    };
  }, [wake, bump]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlay) {
        setOverlay(null);
        return true;
      }
      if (tab !== 'trips') {
        setTab('trips');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [overlay, tab]);

  useEffect(() => {
    if (fontsLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  const nav: Nav = {
    tick,
    openTrip: (id) => setOverlay({ name: 'trip', id }),
    openClassify: () => setOverlay({ name: 'classify' }),
    openBulk: () => setOverlay({ name: 'bulk' }),
    openAddTrip: () => setOverlay({ name: 'add' }),
    goTab: (t) => {
      setOverlay(null);
      setTab(t);
    },
    back: () => setOverlay(null),
  };

  let content: React.ReactNode;
  if (!onboarded) {
    content = (
      <OnboardingScreen
        onDone={() => {
          setOnboarded(true);
          bump();
        }}
      />
    );
  } else if (overlay?.name === 'classify') {
    content = <ClassifyScreen {...nav} />;
  } else if (overlay?.name === 'bulk') {
    content = <BulkScreen {...nav} />;
  } else if (overlay?.name === 'add') {
    content = <AddTripScreen {...nav} />;
  } else if (overlay?.name === 'trip') {
    content = <TripDetailScreen key={overlay.id} {...nav} id={overlay.id} />;
  } else {
    content = (
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          {tab === 'trips' ? <TripsScreen {...nav} /> : null}
          {tab === 'map' ? <TeamMapScreen {...nav} /> : null}
          {tab === 'reports' ? <ReportsScreen {...nav} /> : null}
          {tab === 'settings' ? <SettingsScreen {...nav} /> : null}
        </View>
        <TabBar tab={tab} onTab={nav.goTab} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: C.black }}>{content}</View>
    </SafeAreaProvider>
  );
}

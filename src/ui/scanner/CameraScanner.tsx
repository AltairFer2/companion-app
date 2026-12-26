import type { BarcodeType } from 'expo-camera';
import { CameraView, PermissionStatus, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, View } from 'react-native';

import { t } from '@/core/i18n';

import { Button } from '../actions/Button';
import { Banner } from '../feedback/Banner';
import { Modal } from '../feedback/Modal';
import { EmptyState, LoadingState } from '../feedback/states';
import { Columns } from '../layout/Columns';
import { Stack } from '../layout/Stack';
import { Text } from '../typography/Text';
import type { CameraScannerProps } from './CameraScanner.types';

/** En Android se lee con la cámara del teléfono o de la tableta. */
export const CAMERA_SCANNER_SUPPORTED = true;

/** Los códigos de un mostrador: de barras de producto y QR. */
const BARCODE_TYPES: BarcodeType[] = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'code93',
  'itf14',
  'codabar',
  'qr',
];

const CAMERA_STYLE = { flex: 1 } as const;

interface ScannerBodyProps extends Pick<CameraScannerProps, 'notice' | 'caption' | 'testID'> {
  /** Con la lectura en pausa la cámara sigue a la vista, pero no se le piden códigos. */
  paused: boolean;
  onRead: (data: string) => void;
  onResume: () => void;
}

/** Lo que va dentro de la ventana: el permiso, la cámara y el resultado de la lectura. */
function ScannerBody({ paused, onRead, onResume, notice, caption, testID }: ScannerBodyProps) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [failed, setFailed] = useState(false);

  const undetermined = permission?.status === PermissionStatus.UNDETERMINED;
  useEffect(() => {
    // Quien abrió la ventana ya pidió escanear: el permiso se pide una vez, sin otro toque.
    if (undetermined) {
      void requestPermission();
    }
  }, [undetermined, requestPermission]);

  useEffect(() => {
    // El permiso también se cambia en los ajustes, fuera de la app: al regresar se consulta, sin pedirlo.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void getPermission();
      }
    });
    return () => subscription.remove();
  }, [getPermission]);

  if (!permission || undetermined) {
    return <LoadingState label={t('scanner.preparing')} />;
  }
  if (!permission.granted) {
    return permission.canAskAgain ? (
      <EmptyState
        actionLabel={t('scanner.allow')}
        description={t('scanner.deniedDescription')}
        icon="camera-off"
        onAction={() => void requestPermission()}
        title={t('scanner.deniedTitle')}
      />
    ) : (
      <EmptyState
        actionLabel={t('scanner.openSettings')}
        description={t('scanner.blockedDescription')}
        icon="camera-off"
        onAction={() => void Linking.openSettings()}
        title={t('scanner.deniedTitle')}
      />
    );
  }
  if (failed) {
    return (
      <EmptyState
        description={t('scanner.unavailableDescription')}
        icon="camera-off"
        title={t('scanner.unavailableTitle')}
      />
    );
  }
  return (
    // Una tableta acostada es ancha pero baja: con el resultado bajo la cámara,
    // el aviso, el carrito y la ayuda quedaban ocultos tras el pie de la
    // ventana. En pantalla ancha van al lado; en teléfono, apilados.
    <Columns>
      {/* Alto fijo del tema: sin él la vista previa mide cero y no se ve. */}
      <View className="h-camera overflow-hidden rounded-xl bg-black">
        <CameraView
          barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
          facing="back"
          onBarcodeScanned={paused ? undefined : ({ data }) => onRead(data)}
          onMountError={() => setFailed(true)}
          // Sin proporción, Android amplía la imagen hasta llenar el recuadro y lo
          // que sobra no se recorta: se dibujaba encima del catálogo.
          ratio="4:3"
          style={CAMERA_STYLE}
          testID={testID}
        />
      </View>
      {/* Compacto, para que en un teléfono angosto la ayuda no quede tras el pie. */}
      <Stack gap="sm">
        {notice ? <Banner message={notice.message} tone={notice.tone} /> : null}
        {caption ? <Text weight="semibold">{caption}</Text> : null}
        {/* Junto al resultado y no al pie: en el borde de abajo descansa la mano
            que sostiene el dispositivo, y un roce pediría otra lectura. */}
        {paused ? (
          <Button icon="barcode-scan" label={t('scanner.next')} onPress={onResume} />
        ) : null}
        <Text size="sm" tone="muted">
          {t(paused ? 'scanner.hintPaused' : 'scanner.hint')}
        </Text>
      </Stack>
    </Columns>
  );
}

/**
 * La ventana abierta. Lee un código y se pausa. Que la cámara deje de entregar
 * cuadros no dice que el producto salió de su vista (pierde el enfoque, se
 * mueve, se satura), así que el tiempo nunca rearma la lectura: solo la
 * persona, con «Escanear siguiente».
 */
function ScannerWindow({ title, onClose, onScan, ...body }: Omit<CameraScannerProps, 'visible'>) {
  const [paused, setPaused] = useState(false);
  // La pantalla tarda un instante en enterarse de la pausa: los cuadros que ya
  // venían en camino se detienen aquí.
  const taken = useRef(false);

  const read = (data: string) => {
    const code = data.trim();
    if (code === '' || taken.current) {
      return;
    }
    // Primero la pausa y después el código: quien lo recibe ya no compite con otra lectura.
    taken.current = true;
    setPaused(true);
    onScan(code);
  };

  const resume = () => {
    taken.current = false;
    setPaused(false);
  };

  return (
    <Modal
      footer={
        // Mientras hay pausa, la acción principal es leer el siguiente.
        <Button
          label={t('scanner.done')}
          onPress={onClose}
          variant={paused ? 'secondary' : 'primary'}
        />
      }
      onClose={onClose}
      // Ancha, para que la cámara y el resultado quepan lado a lado.
      size="lg"
      title={title}
      visible
    >
      <ScannerBody {...body} onRead={read} onResume={resume} paused={paused} />
    </Modal>
  );
}

/**
 * Ventana para leer códigos con la cámara del dispositivo. Solo muestra la
 * vista previa: no toma fotos ni guarda o envía imágenes; el código se
 * reconoce en el dispositivo.
 *
 * Existe solo mientras está abierta: al cerrarla la cámara se apaga, y abrirla
 * de nuevo es pedir una lectura, así que cada apertura empieza sin pausa.
 */
export function CameraScanner({ visible, ...window }: CameraScannerProps) {
  return visible ? <ScannerWindow {...window} /> : null;
}

import { useState } from 'react';

import { t } from '@/core/i18n';

import { Button } from '../../actions/Button';
import { Banner } from '../../feedback/Banner';
import { ConfirmDialog } from '../../feedback/ConfirmDialog';
import { Modal } from '../../feedback/Modal';
import { EmptyState, ErrorState, LoadingState } from '../../feedback/states';
import { useToast } from '../../feedback/Toast';
import { Card } from '../../layout/Card';
import { Columns } from '../../layout/Columns';
import { Screen } from '../../layout/Screen';
import { Row } from '../../layout/Stack';
import { Text } from '../../typography/Text';

type OpenDialog = 'none' | 'modal' | 'confirm' | 'notice';

/** Avisos, ventanas modales, diálogos y estados de carga, vacío y error. */
export function FeedbackSection() {
  const { showToast } = useToast();
  const [openDialog, setOpenDialog] = useState<OpenDialog>('none');
  const [offlineBannerVisible, setOfflineBannerVisible] = useState(true);

  const closeDialog = () => setOpenDialog('none');

  return (
    <Screen
      subtitle={t('showcase.feedback.subtitle')}
      testID="showcase-feedback"
      title={t('showcase.feedback.title')}
    >
      <Card gap="md" title={t('showcase.feedback.banners')}>
        <Banner message={t('showcase.feedback.infoMessage')} />
        <Banner
          message={t('showcase.feedback.successMessage')}
          title={t('showcase.feedback.successTitle')}
          tone="success"
        />
        {offlineBannerVisible ? (
          <Banner
            message={t('showcase.feedback.warningMessage')}
            onDismiss={() => setOfflineBannerVisible(false)}
            title={t('showcase.feedback.warningTitle')}
            tone="warning"
          />
        ) : (
          <Row>
            <Button
              label={t('showcase.feedback.showWarningAgain')}
              onPress={() => setOfflineBannerVisible(true)}
              size="sm"
              variant="ghost"
            />
          </Row>
        )}
        <Banner
          actionLabel={t('common.retry')}
          message={t('showcase.feedback.dangerMessage')}
          onAction={() => showToast({ message: t('showcase.feedback.retrying') })}
          tone="danger"
        />
      </Card>

      <Card gap="md" title={t('showcase.feedback.toasts')}>
        <Row gap="sm" wrap>
          <Button
            label={t('showcase.tone.info')}
            onPress={() => showToast({ message: t('showcase.feedback.infoMessage') })}
            variant="secondary"
          />
          <Button
            label={t('showcase.tone.success')}
            onPress={() =>
              showToast({ message: t('showcase.feedback.successMessage'), tone: 'success' })
            }
            variant="secondary"
          />
          <Button
            label={t('showcase.tone.danger')}
            onPress={() =>
              showToast({ message: t('showcase.feedback.dangerMessage'), tone: 'danger' })
            }
            variant="secondary"
          />
        </Row>
      </Card>

      <Card gap="md" title={t('showcase.feedback.dialogs')}>
        <Row gap="sm" wrap>
          <Button
            label={t('showcase.feedback.openModal')}
            onPress={() => setOpenDialog('modal')}
            variant="secondary"
          />
          <Button
            label={t('showcase.feedback.openConfirm')}
            onPress={() => setOpenDialog('confirm')}
            variant="secondary"
          />
          <Button
            label={t('showcase.feedback.openNotice')}
            onPress={() => setOpenDialog('notice')}
            variant="secondary"
          />
        </Row>
      </Card>

      <Columns>
        <Card title={t('showcase.feedback.emptyState')}>
          <EmptyState
            actionLabel={t('showcase.feedback.emptyAction')}
            description={t('showcase.feedback.emptyDescription')}
            icon="package-variant"
            onAction={() => showToast({ message: t('showcase.feedback.emptyActionDone') })}
            title={t('showcase.feedback.emptyTitle')}
          />
        </Card>
        <Card title={t('showcase.feedback.loadingState')}>
          <LoadingState label={t('showcase.feedback.loadingLabel')} />
        </Card>
        <Card title={t('showcase.feedback.errorState')}>
          <ErrorState
            message={t('showcase.feedback.errorMessage')}
            onRetry={() => showToast({ message: t('showcase.feedback.retrying') })}
          />
        </Card>
      </Columns>

      <Modal
        footer={
          <>
            <Button label={t('common.cancel')} onPress={closeDialog} variant="secondary" />
            <Button label={t('common.accept')} onPress={closeDialog} />
          </>
        }
        onClose={closeDialog}
        title={t('showcase.feedback.modalTitle')}
        visible={openDialog === 'modal'}
      >
        <Text>{t('showcase.feedback.modalBody')}</Text>
      </Modal>

      <ConfirmDialog
        message={t('showcase.feedback.confirmMessage')}
        onCancel={closeDialog}
        onConfirm={() => {
          closeDialog();
          showToast({ message: t('showcase.feedback.confirmed'), tone: 'success' });
        }}
        title={t('showcase.feedback.confirmTitle')}
        visible={openDialog === 'confirm'}
      />

      <ConfirmDialog
        message={t('showcase.feedback.noticeMessage')}
        onConfirm={closeDialog}
        title={t('showcase.feedback.noticeTitle')}
        visible={openDialog === 'notice'}
      />
    </Screen>
  );
}

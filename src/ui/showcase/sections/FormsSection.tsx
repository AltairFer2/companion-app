import { useState } from 'react';

import { t } from '@/core/i18n';

import { Button } from '../../actions/Button';
import { Badge } from '../../data/Badge';
import { useToast } from '../../feedback/Toast';
import { Checkbox } from '../../forms/Checkbox';
import { FormField } from '../../forms/FormField';
import { NumberField } from '../../forms/NumberField';
import { SearchField } from '../../forms/SearchField';
import { Select } from '../../forms/Select';
import { Switch } from '../../forms/Switch';
import { TextField } from '../../forms/TextField';
import { Card } from '../../layout/Card';
import { Columns } from '../../layout/Columns';
import { Screen } from '../../layout/Screen';
import { Row } from '../../layout/Stack';
import { Text } from '../../typography/Text';
import type { SampleCategory } from '../sampleData';
import { SAMPLE_CATEGORY_OPTIONS } from '../sampleData';

const MAX_SAMPLE_STOCK = 9999;

/** Campos de formulario, con validación de ejemplo al guardar. */
export function FormsSection() {
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [price, setPrice] = useState<number | null>(42.5);
  const [stock, setStock] = useState<number | null>(12);
  const [category, setCategory] = useState<SampleCategory | null>(null);
  const [search, setSearch] = useState('');
  const [tracksStock, setTracksStock] = useState(true);
  const [acceptsTerms, setAcceptsTerms] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const nameError = submitted && !name.trim() ? t('showcase.forms.nameRequired') : undefined;
  const categoryError =
    submitted && category === null ? t('showcase.forms.categoryRequired') : undefined;
  const termsError = submitted && !acceptsTerms ? t('showcase.forms.termsRequired') : undefined;

  const save = () => {
    setSubmitted(true);
    const isValid = name.trim() !== '' && category !== null && acceptsTerms;
    showToast(
      isValid
        ? { message: t('showcase.forms.saved'), tone: 'success' }
        : { message: t('showcase.forms.invalid'), tone: 'danger' },
    );
  };

  return (
    <Screen
      subtitle={t('showcase.forms.subtitle')}
      testID="showcase-forms"
      title={t('showcase.forms.title')}
    >
      <Card gap="md" title={t('showcase.forms.textFields')}>
        <Columns>
          <TextField
            error={nameError}
            label={t('showcase.forms.name')}
            onChangeText={setName}
            placeholder={t('showcase.forms.namePlaceholder')}
            required
            value={name}
          />
          <TextField
            helpText={t('showcase.forms.emailHelp')}
            label={t('showcase.forms.email')}
            leadingIcon="email-outline"
            onChangeText={setEmail}
            type="email"
            value={email}
          />
        </Columns>
        <TextField
          label={t('showcase.forms.notes')}
          multiline
          onChangeText={setNotes}
          value={notes}
        />
        <TextField
          disabled
          label={t('showcase.forms.disabledField')}
          onChangeText={setName}
          value={t('showcase.forms.disabledValue')}
        />
      </Card>

      <Card gap="md" title={t('showcase.forms.numbers')}>
        <Columns>
          <NumberField
            decimals={2}
            helpText={t('showcase.forms.priceHelp')}
            label={t('showcase.forms.price')}
            min={0}
            onChangeValue={setPrice}
            padDecimals
            prefix={t('showcase.forms.currencySymbol')}
            value={price}
          />
          <NumberField
            label={t('showcase.forms.stock')}
            max={MAX_SAMPLE_STOCK}
            min={0}
            onChangeValue={setStock}
            suffix={t('showcase.forms.pieces')}
            value={stock}
          />
        </Columns>
        <Text tone="muted">
          {t('showcase.forms.numberValues', {
            price: price === null ? t('common.emptyValue') : price,
            stock: stock === null ? t('common.emptyValue') : stock,
          })}
        </Text>
      </Card>

      <Card gap="md" title={t('showcase.forms.choices')}>
        <SearchField onChangeText={setSearch} value={search} />
        <Select
          clearable
          error={categoryError}
          label={t('showcase.forms.category')}
          onChange={setCategory}
          options={SAMPLE_CATEGORY_OPTIONS}
          required
          searchable
          value={category}
        />
        <Switch
          helpText={t('showcase.forms.tracksStockHelp')}
          label={t('showcase.forms.tracksStock')}
          onValueChange={setTracksStock}
          value={tracksStock}
        />
        <Checkbox
          checked={acceptsTerms}
          error={termsError}
          label={t('showcase.forms.terms')}
          onChange={setAcceptsTerms}
        />
        <FormField helpText={t('showcase.forms.customHelp')} label={t('showcase.forms.custom')}>
          <Badge
            label={tracksStock ? t('showcase.forms.stockOn') : t('showcase.forms.stockOff')}
            tone={tracksStock ? 'success' : 'neutral'}
          />
        </FormField>
      </Card>

      <Row gap="sm" justify="end">
        <Button icon="content-save" label={t('showcase.forms.save')} onPress={save} />
      </Row>
    </Screen>
  );
}

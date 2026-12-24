/**
 * Sistema de diseño de Companion Mitsu. Todo lo que la app dibuja sale de aquí:
 * los módulos importan de `@/ui` y nunca de `react-native`.
 */
export { Button } from './actions/Button';
export type { ButtonProps, ButtonSize } from './actions/Button';
export type { ButtonVariant } from './actions/buttonStyles';
export { IconButton } from './actions/IconButton';
export type { IconButtonProps, IconButtonSize } from './actions/IconButton';

export { BrandLogo } from './brand/BrandLogo';
export type { BrandLogoProps, BrandLogoSize, BrandLogoVariant } from './brand/BrandLogo';
export { GoogleButton } from './brand/GoogleButton';
export type { GoogleButtonProps } from './brand/GoogleButton';

export { ActionCard } from './data/ActionCard';
export type { ActionCardProps } from './data/ActionCard';

export { Badge } from './data/Badge';
export type { BadgeProps } from './data/Badge';
export { DataTable, PaginationBar } from './data/DataTable';
export type {
  DataTableColumn,
  DataTablePagination,
  DataTableProps,
  DataTableRowAction,
  PaginationBarProps,
} from './data/DataTable';
export { Tile, TileGrid, tileColorFor, TILE_COLOR_COUNT } from './data/Tile';
export type { TileAction, TileGridProps, TileProps } from './data/Tile';

export { Banner } from './feedback/Banner';
export type { BannerProps } from './feedback/Banner';
export { ConfirmDialog } from './feedback/ConfirmDialog';
export type { ConfirmDialogProps } from './feedback/ConfirmDialog';
export { Modal } from './feedback/Modal';
export type { ModalProps, ModalSize } from './feedback/Modal';
export { EmptyState, ErrorState, LoadingState } from './feedback/states';
export type { EmptyStateProps, ErrorStateProps, LoadingStateProps } from './feedback/states';
export { ToastProvider, useToast } from './feedback/Toast';
export type { ToastApi, ToastOptions } from './feedback/Toast';
export type { NoticeTone } from './feedback/toneStyles';

export { ChipGroup } from './forms/ChipGroup';
export type { ChipGroupProps, ChipOption } from './forms/ChipGroup';
export { Checkbox } from './forms/Checkbox';
export type { CheckboxProps } from './forms/Checkbox';
export type { FieldProps } from './forms/fieldProps';
export { FormField } from './forms/FormField';
export type { FormFieldProps } from './forms/FormField';
export { IconPicker, PROFILE_ICONS } from './forms/IconPicker';
export type { IconPickerProps } from './forms/IconPicker';
export { FileButton } from './forms/FileButton';
export type { FileButtonProps } from './forms/FileButton.types';
export { ImageField } from './forms/ImageField';
export type { ImageFieldProps, ImageFieldShape } from './forms/ImageField.types';
export { DEFAULT_IMAGE_ACCEPT, DEFAULT_MAX_IMAGE_BYTES } from './forms/imageFile';
export type { PickedFile, PickedImage } from './forms/imageFile';
export { NumberField } from './forms/NumberField';
export type { NumberFieldProps } from './forms/NumberField';
export { QuickAmounts } from './forms/QuickAmounts';
export type { QuickAmount, QuickAmountsProps } from './forms/QuickAmounts';
export { SearchField } from './forms/SearchField';
export type { SearchFieldProps } from './forms/SearchField';
export { SegmentedControl } from './forms/SegmentedControl';
export type { SegmentedControlProps, SegmentedOption } from './forms/SegmentedControl';
export { Select } from './forms/Select';
export type { SelectOption, SelectProps, SelectValue } from './forms/Select';
export { Switch } from './forms/Switch';
export type { SwitchProps } from './forms/Switch';
export { TextField } from './forms/TextField';
export type { TextFieldProps, TextFieldType } from './forms/TextField';

export { useBreakpoint, useFitsAside } from './hooks/useBreakpoint';
export type { Breakpoint } from './hooks/useBreakpoint';

export { Icon } from './icons/Icon';
export type { IconName, IconProps, IconSize } from './icons/Icon';

export { Card } from './layout/Card';
export type { CardProps } from './layout/Card';
export { Centered } from './layout/Centered';
export type { CenteredProps, CenteredWidth } from './layout/Centered';
export { Columns } from './layout/Columns';
export type { ColumnsProps } from './layout/Columns';
export { Divider } from './layout/Divider';
export type { DividerProps } from './layout/Divider';
export { Screen } from './layout/Screen';
export type { ScreenProps } from './layout/Screen';
export { ScrollArea } from './layout/ScrollArea';
export type { ScrollAreaProps } from './layout/ScrollArea';
export { Row, Stack } from './layout/Stack';
export type { RowProps, StackAlign, StackJustify, StackProps } from './layout/Stack';
export { Tabs } from './layout/Tabs';
export type { TabItem, TabsProps } from './layout/Tabs';

export { Avatar } from './media/Avatar';
export type { AvatarProps, AvatarSize } from './media/Avatar';
export { Cover } from './media/Cover';
export type { CoverHeight, CoverProps } from './media/Cover';
export { Thumbnail } from './media/Thumbnail';
export type { ThumbnailProps, ThumbnailSize } from './media/Thumbnail';

export { Entrance } from './motion/Entrance';
export type { EntranceKind, EntranceProps } from './motion/motion.types';

export type { NeonDividerProps, NeonFrameProps } from './neon/neon.types';
export { NeonDivider } from './neon/NeonDivider';
export { NeonFrame } from './neon/NeonFrame';
export { NeonText } from './neon/NeonText';
export type { NeonTextProps, NeonTextSize } from './neon/NeonText';

export { CAMERA_SCANNER_SUPPORTED, CameraScanner } from './scanner/CameraScanner';
export type { CameraScannerProps, ScanNotice } from './scanner/CameraScanner.types';
export { useKeyboardScanner } from './scanner/useKeyboardScanner';

export { AppShell } from './shell/AppShell';
export type { AppShellEntry, AppShellProps, AppShellUser } from './shell/AppShell';
export { AuthLayout } from './shell/AuthLayout';
export type { AuthHighlight, AuthLayoutProps } from './shell/AuthLayout';

export type { ThemeName } from './theme/theme.types';
export { ThemeProvider, useTheme } from './theme/ThemeProvider';
export type { ThemeApi, ThemeProviderProps } from './theme/ThemeProvider';
export { ThemeToggle } from './theme/ThemeToggle';
export type { ThemeToggleProps } from './theme/ThemeToggle';

export { Heading } from './typography/Heading';
export type { HeadingLevel, HeadingProps } from './typography/Heading';
export { Text } from './typography/Text';
export type { TextAlign, TextProps, TextSize, TextTone, TextWeight } from './typography/Text';

export type { Space, Tone } from './types';

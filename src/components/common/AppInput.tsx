import { forwardRef, type ReactNode, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, type TextInputProps, View } from 'react-native';

import { IS_IOS } from '@/lib/platform';
import { radius, spacing, typography, uiDensity, useThemeColors } from '@/theme';

import { AppText } from './AppText';
import { FloatingMaterial } from './FloatingMaterial';

type Props = TextInputProps & {
  invalid?: boolean;
  /** Borderless editable segment inside a compound field. */
  variant?: 'default' | 'segment';
  /** Short field name. Always rendered above the control as a muted caption. */
  label?: string;
  /** Supporting copy. Always rendered below the control as a muted caption. */
  description?: string;
  /** Current validation error. Replaces `description` and marks the field invalid. */
  error?: string;
  /** Control rendered beside the input, such as a scan or add action. */
  trailingAccessory?: ReactNode;
  /** Compact control rendered inside the input at its logical end. */
  inputTrailingAccessory?: ReactNode;
};

export const AppInput = forwardRef<TextInput, Props>(function AppInput(
  {
    invalid,
    variant = 'default',
    label,
    description,
    error,
    trailingAccessory,
    inputTrailingAccessory,
    style,
    onFocus,
    onBlur,
    onChangeText,
    accessibilityLabel,
    placeholder,
    value,
    defaultValue,
    ...rest
  },
  ref,
) {
  const c = useThemeColors();
  const inputRef = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inputRef.current!, []);
  const [focused, setFocused] = useState(false);
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? '');

  const hasError = invalid === true || error != null;
  const supportingText = error ?? description;
  const showFocusOutline = focused && !IS_IOS;
  const outlineColor = hasError ? c.danger : showFocusOutline ? c.accent : undefined;
  const multiline = rest.multiline ?? false;
  const currentValue = value ?? uncontrolledValue;
  const showTruncatedPlaceholder = !multiline && placeholder != null && currentValue.length === 0;
  const textAlign = StyleSheet.flatten(style)?.textAlign;

  const segment = variant === 'segment';
  const fieldRadius = segment ? radius.md : multiline ? radius['2xl'] : radius.full;
  // Keep the former border inset so the material change preserves text alignment.
  const contentInset = segment ? 0 : 1;
  const inputVariant = segment ? 'title' : 'body';
  const inputTypography = typography[inputVariant];
  const usesNativeLineHeight = !inputTypography.fontFamily;

  const input = (
    <Pressable
      accessible={false}
      focusable={false}
      tabIndex={-1}
      onPress={() => {
        if (rest.editable !== false) inputRef.current?.focus();
      }}
      style={{
        borderRadius: fieldRadius,
        backgroundColor: 'transparent',
        paddingHorizontal: segment ? spacing.xs : uiDensity.inputHorizontalPadding + contentInset,
        height: multiline ? undefined : uiDensity.inputHeight,
        minHeight: multiline ? uiDensity.multilineInputMinHeight : undefined,
        paddingVertical: (multiline ? spacing.md : 0) + contentInset,
        justifyContent: multiline ? 'flex-start' : 'center',
        flexDirection: 'row',
        alignItems: multiline ? 'stretch' : 'center',
      }}
    >
      {segment ? null : <FloatingMaterial cornerRadius={fieldRadius} />}
      {!segment && hasError && showFocusOutline ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              top: -2,
              right: -2,
              bottom: -2,
              left: -2,
              borderRadius: fieldRadius + 2,
              borderWidth: contentInset,
              borderColor: c.accent,
            },
          ]}
        />
      ) : null}
      {!segment && outlineColor != null ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: fieldRadius,
              borderWidth: contentInset,
              borderColor: outlineColor,
            },
          ]}
        />
      ) : null}
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignSelf: 'stretch',
          alignItems: multiline ? 'stretch' : 'center',
        }}
      >
        {showTruncatedPlaceholder ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              insetBlock: 0,
              insetInline: 0,
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <AppText
              variant={inputVariant}
              naturalLineHeight={usesNativeLineHeight}
              tone="muted"
              numberOfLines={1}
              ellipsizeMode="tail"
              style={textAlign == null ? undefined : { textAlign }}
            >
              {placeholder}
            </AppText>
          </View>
        ) : null}
        <TextInput
          ref={inputRef}
          placeholderTextColor={c.textMuted}
          {...rest}
          value={value}
          defaultValue={defaultValue}
          placeholder={multiline ? placeholder : undefined}
          multiline={multiline}
          numberOfLines={multiline ? rest.numberOfLines : 1}
          accessibilityLabel={accessibilityLabel ?? label ?? placeholder}
          onChangeText={(nextValue) => {
            setUncontrolledValue(nextValue);
            onChangeText?.(nextValue);
          }}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            {
              color: c.text,
              fontSize: inputTypography.fontSize,
              lineHeight: usesNativeLineHeight ? undefined : inputTypography.lineHeight,
              fontFamily: inputTypography.fontFamily,
              flex: 1,
              // HTML inputs have an intrinsic width; constrain them to the field shell.
              minWidth: 0,
              width: '100%',
              paddingVertical: 0,
              // The shell owns the inset; native padding would offset the caret
              // from the separately rendered single-line placeholder.
              paddingStart: 0,
              paddingEnd: 0,
              textAlignVertical: multiline ? 'top' : 'center',
              outlineStyle: 'solid',
              outlineWidth: 0,
            },
            style,
          ]}
        />
      </View>
      {inputTrailingAccessory ? (
        <View style={{ flexShrink: 0 }}>{inputTrailingAccessory}</View>
      ) : null}
    </Pressable>
  );

  const control =
    trailingAccessory == null ? (
      input
    ) : (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>{input}</View>
        {trailingAccessory}
      </View>
    );

  if (label == null && supportingText == null && trailingAccessory == null) return input;

  return (
    <View style={{ gap: spacing.xs }}>
      {label != null ? (
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
      ) : null}
      {control}
      {supportingText != null ? (
        <AppText variant="caption" tone={hasError ? 'danger' : 'muted'}>
          {supportingText}
        </AppText>
      ) : null}
    </View>
  );
});
